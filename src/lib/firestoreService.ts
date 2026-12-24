import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import {
  LIMITS,
  type BaRekon,
  type BaRekonItem,
  type DpaItem,
  type InputLevel,
  type MasterSumberDana,
  type OpdItem,
  type RealisasiItem,
  type RiwayatAksi,
  type RiwayatLog,
  type UserProfile,
  type UserRole,
} from '../types';
import {
  buildNomorBa,
  clampStr,
  computeRekonOutcome,
  hashKey,
  sanitizeDocId,
  todayIso,
} from './reconcile';
import type { ParsedDpaRow, ParsedRealisasiRow } from './excelEngine';

function chunkArray<T>(arr: T[], size = 200): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function makeLogId(prefix = 'log'): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return sanitizeDocId(`${prefix}_${Date.now()}_${rand}`, LIMITS.docId);
}

/* ================= USER PROFILE & RBAC ================= */
export async function ensureUserProfile(
  uid: string,
  email: string,
  displayName: string,
): Promise<UserProfile> {
  const ref = doc(db, 'users', uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const isInitialAdmin = email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
    const safeName = clampStr(displayName || email.split('@')[0] || 'Pengguna', LIMITS.displayName);
    const payload = {
      uid,
      email: clampStr(email, LIMITS.email),
      displayName: safeName,
      role: (isInitialAdmin ? 'admin' : 'pending') as UserRole,
      kodeOpd: '',
      namaOpd: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
    const created = await getDoc(ref);
    return created.data() as UserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }
}

export async function listUsers(): Promise<UserProfile[]> {
  try {
    const q = query(collection(db, 'users'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

export async function updateUserRole(
  targetUid: string,
  role: UserRole,
  kodeOpd: string,
  namaOpd: string,
  displayName: string,
): Promise<void> {
  const ref = doc(db, 'users', targetUid);
  try {
    await updateDoc(ref, {
      role,
      kodeOpd: role === 'opd' ? clampStr(kodeOpd, LIMITS.kodeOpd) : '',
      namaOpd: role === 'opd' ? clampStr(namaOpd, LIMITS.namaOpd) : '',
      displayName: clampStr(displayName || 'Pengguna', LIMITS.displayName),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
  }
}

/* ================= MASTER DATA QUERIES ================= */
export async function listOpd(profile: UserProfile): Promise<OpdItem[]> {
  try {
    const constraints: QueryConstraint[] = [];
    if (profile.role === 'opd') {
      constraints.push(where('kodeOpd', '==', profile.kodeOpd));
    }
    constraints.push(limit(250));
    const snap = await getDocs(query(collection(db, 'opdList'), ...constraints));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<OpdItem, 'id'>) }))
      .sort((a, b) => a.kodeOpd.localeCompare(b.kodeOpd));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'opdList');
  }
}

export async function listMasterSumberDana(): Promise<MasterSumberDana[]> {
  try {
    const q = query(collection(db, 'masterSumberDana'), where('tahun', '>=', 2000), limit(250));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<MasterSumberDana, 'id'>) }))
      .sort((a, b) => a.namaSumber.localeCompare(b.namaSumber));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'masterSumberDana');
  }
}

export async function listDpaItems(profile: UserProfile): Promise<DpaItem[]> {
  try {
    const constraints: QueryConstraint[] = [];
    if (profile.role === 'opd') {
      constraints.push(where('kodeOpd', '==', profile.kodeOpd));
    }
    constraints.push(limit(500));
    const snap = await getDocs(query(collection(db, 'dpaItems'), ...constraints));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<DpaItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'dpaItems');
  }
}

export async function listRealisasi(profile: UserProfile): Promise<RealisasiItem[]> {
  try {
    const constraints: QueryConstraint[] = [];
    if (profile.role === 'opd') {
      constraints.push(where('kodeOpd', '==', profile.kodeOpd));
    }
    constraints.push(limit(500));
    const snap = await getDocs(query(collection(db, 'realisasi'), ...constraints));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<RealisasiItem, 'id'>) }))
      .sort((a, b) => {
        if (a.bulanIndex !== b.bulanIndex) return a.bulanIndex - b.bulanIndex;
        if (a.kodeOpd !== b.kodeOpd) return a.kodeOpd.localeCompare(b.kodeOpd);
        return a.noSp2d.localeCompare(b.noSp2d);
      });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'realisasi');
  }
}

export async function listBaRekon(profile: UserProfile): Promise<BaRekon[]> {
  try {
    const constraints: QueryConstraint[] = [];
    if (profile.role === 'opd') {
      constraints.push(where('kodeOpd', '==', profile.kodeOpd));
    }
    constraints.push(orderBy('createdAt', 'desc'), limit(100));
    const snap = await getDocs(query(collection(db, 'baRekon'), ...constraints));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BaRekon, 'id'>) }));
  } catch (error) {
    // Fallback without orderBy if composite index isn't created yet for OPD filter
    try {
      const constraints: QueryConstraint[] = [];
      if (profile.role === 'opd') {
        constraints.push(where('kodeOpd', '==', profile.kodeOpd));
      }
      constraints.push(limit(100));
      const snap = await getDocs(query(collection(db, 'baRekon'), ...constraints));
      return snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<BaRekon, 'id'>) }))
        .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
    } catch (innerErr) {
      handleFirestoreError(innerErr, OperationType.LIST, 'baRekon');
    }
  }
}

export async function listBaRekonItems(baId: string, profile: UserProfile): Promise<BaRekonItem[]> {
  const path = `baRekon/${baId}/items`;
  try {
    const constraints: QueryConstraint[] = [];
    if (profile.role === 'opd') {
      constraints.push(where('kodeOpd', '==', profile.kodeOpd));
    }
    constraints.push(limit(400));
    const snap = await getDocs(query(collection(db, 'baRekon', baId, 'items'), ...constraints));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BaRekonItem, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listRiwayat(profile: UserProfile): Promise<RiwayatLog[]> {
  try {
    const constraints: QueryConstraint[] = [];
    if (profile.role === 'opd') {
      constraints.push(where('kodeOpd', '==', profile.kodeOpd));
    }
    constraints.push(limit(300));
    const snap = await getDocs(query(collection(db, 'riwayat'), ...constraints));
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<RiwayatLog, 'id'>) }))
      .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'riwayat');
  }
}

/* ================= ADMIN IMPORTS ================= */
function isPermissionDeniedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  return (
    e.code === 'permission-denied' ||
    (typeof e.message === 'string' && /missing or insufficient permissions/i.test(e.message))
  );
}

async function fetchAllDocIds(
  colName: string,
  pageSize = 2500,
  onProgress?: (loaded: number) => void,
): Promise<Set<string>> {
  const ids = new Set<string>();
  let lastDoc: QueryDocumentSnapshot | null = null;
  while (true) {
    const constraints: QueryConstraint[] = [orderBy(documentId()), limit(pageSize)];
    if (lastDoc) constraints.push(startAfter(lastDoc));
    const snap = await getDocs(query(collection(db, colName), ...constraints));
    for (const d of snap.docs) ids.add(d.id);
    onProgress?.(ids.size);
    if (snap.docs.length < pageSize) break;
    lastDoc = snap.docs[snap.docs.length - 1];
  }
  return ids;
}

async function fetchAllOpdMap(pageSize = 1000): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  let lastDoc: QueryDocumentSnapshot | null = null;
  while (true) {
    const constraints: QueryConstraint[] = [orderBy(documentId()), limit(pageSize)];
    if (lastDoc) constraints.push(startAfter(lastDoc));
    const snap = await getDocs(query(collection(db, 'opdList'), ...constraints));
    for (const d of snap.docs) {
      const data = d.data() as { namaOpd?: string };
      map.set(d.id, data.namaOpd || '');
    }
    if (snap.docs.length < pageSize) break;
    lastDoc = snap.docs[snap.docs.length - 1];
  }
  return map;
}

export async function importDpaToFirestore(
  rows: ParsedDpaRow[],
  opds: { id: string; kodeOpd: string; namaOpd: string }[],
  sources: { id: string; namaSumber: string; tahun: number }[],
  actor: UserProfile,
  onProgress?: (text: string) => void,
): Promise<{ dpaCount: number; opdCount: number; sourceCount: number }> {
  // Deduplicate by doc ID to avoid conflicting writes inside one batch
  const uniqueOpds = Array.from(new Map(opds.map((o) => [o.id, o])).values());
  const uniqueSources = Array.from(new Map(sources.map((s) => [s.id, s])).values());
  const uniqueRows = Array.from(new Map(rows.map((r) => [r.id, r])).values());

  let currentOp: OperationType = OperationType.LIST;
  let currentPath = 'dpaItems';

  try {
    const actorName = clampStr(actor.displayName || actor.email || 'Admin', LIMITS.displayName);

    // Ensure every row has a valid year before writing to Firestore
    for (const r of uniqueRows) {
      if (!Number.isFinite(r.tahun) || r.tahun < 2000 || r.tahun > 2100) {
        throw new Error(`Tahun anggaran tidak valid (${r.tahun}). Pastikan tahun antara 2000 - 2100.`);
      }
    }

    onProgress?.('Memeriksa data yang sudah ada...');
    currentOp = OperationType.LIST;
    currentPath = 'opdList / masterSumberDana / dpaItems';
    const [existingOpds, srcSnap, existingDpaIds] = await Promise.all([
      fetchAllOpdMap(),
      getDocs(query(collection(db, 'masterSumberDana'), where('tahun', '>=', 2000), limit(2500))),
      fetchAllDocIds('dpaItems', 2500, (n) => {
        if (n > 0 && n % 2500 === 0) {
          onProgress?.(`Memeriksa data DPA tersimpan (${n.toLocaleString('id-ID')} baris)...`);
        }
      }),
    ]);

    const existingSrcIds = new Set(srcSnap.docs.map((d) => d.id));

    // Only write new or renamed OPDs
    const opdsToWrite = uniqueOpds.filter(
      (o) => existingOpds.get(o.id) !== clampStr(o.namaOpd, LIMITS.namaOpd),
    );
    if (opdsToWrite.length) {
      currentOp = OperationType.WRITE;
      currentPath = 'opdList';
      onProgress?.(`Menyimpan ${opdsToWrite.length} data OPD...`);
      for (const chunk of chunkArray(opdsToWrite, 400)) {
        const batch = writeBatch(db);
        for (const o of chunk) {
          const ref = doc(db, 'opdList', o.id);
          const kodeOpd = clampStr(o.kodeOpd, LIMITS.kodeOpd) || 'UMUM';
          const namaOpd = clampStr(o.namaOpd, LIMITS.namaOpd) || kodeOpd;
          if (existingOpds.has(o.id)) {
            batch.update(ref, {
              kodeOpd,
              namaOpd,
              updatedAt: serverTimestamp(),
            });
          } else {
            batch.set(ref, {
              kodeOpd,
              namaOpd,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
        await batch.commit();
      }
    }

    // Only write new Master Sumber Dana names
    const sourcesToWrite = uniqueSources.filter((s) => !existingSrcIds.has(s.id));
    if (sourcesToWrite.length) {
      currentOp = OperationType.WRITE;
      currentPath = 'masterSumberDana';
      onProgress?.(`Menyimpan ${sourcesToWrite.length} master sumber dana...`);
      for (const chunk of chunkArray(sourcesToWrite, 400)) {
        const batch = writeBatch(db);
        for (const s of chunk) {
          const namaSumber = clampStr(s.namaSumber, LIMITS.sumberDana);
          if (!namaSumber) continue;
          batch.set(doc(db, 'masterSumberDana', s.id), {
            namaSumber,
            tahun: s.tahun,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
    }

    currentOp = OperationType.WRITE;
    currentPath = 'dpaItems';
    let savedDpa = 0;

    const writeDpaChunk = async (chunk: ParsedDpaRow[], knownExisting: Set<string>) => {
      const batch = writeBatch(db);
      for (const r of chunk) {
        const ref = doc(db, 'dpaItems', r.id);
        const sumberDana = clampStr(r.sumberDana, LIMITS.sumberDana);
        if (!sumberDana) continue;
        const fields = {
          kodeOpd: clampStr(r.kodeOpd, LIMITS.kodeOpd),
          namaOpd: clampStr(r.namaOpd, LIMITS.namaOpd),
          kodeSubKeg: clampStr(r.kodeSubKeg, LIMITS.kodeSubKeg),
          namaSubKeg: clampStr(r.namaSubKeg, LIMITS.namaSubKeg),
          kodeAkun: clampStr(r.kodeAkun, LIMITS.kodeAkun),
          namaAkun: clampStr(r.namaAkun, LIMITS.namaAkun),
          sumberDana,
          pagu: Number.isFinite(r.pagu) ? r.pagu : 0,
          tahun: r.tahun,
          updatedAt: serverTimestamp(),
        };
        if (knownExisting.has(r.id)) {
          batch.update(ref, fields);
        } else {
          batch.set(ref, { ...fields, createdAt: serverTimestamp() });
        }
      }
      await batch.commit();
    };

    for (const chunk of chunkArray(uniqueRows, 400)) {
      try {
        await writeDpaChunk(chunk, existingDpaIds);
      } catch (chunkErr) {
        if (!isPermissionDeniedError(chunkErr)) throw chunkErr;
        // Fallback: re-verify exact existence for this chunk in case of concurrent writes
        const snaps = await Promise.all(chunk.map((r) => getDoc(doc(db, 'dpaItems', r.id))));
        snaps.forEach((s) => {
          if (s.exists()) existingDpaIds.add(s.id);
          else existingDpaIds.delete(s.id);
        });
        await writeDpaChunk(chunk, existingDpaIds);
      }
      savedDpa += chunk.length;
      onProgress?.(
        `Menyimpan DPA ${savedDpa.toLocaleString('id-ID')} / ${uniqueRows.length.toLocaleString('id-ID')} baris...`,
      );
    }

    currentOp = OperationType.CREATE;
    currentPath = 'riwayat';
    await setDoc(doc(db, 'riwayat', makeLogId('imp_dpa')), {
      realisasiId: '',
      noSp2d: '',
      kodeOpd: '',
      aksi: 'IMPOR_DATA',
      levelPengisian: 'SISTEM',
      nilaiLama: '',
      nilaiBaru: `${uniqueRows.length} baris DPA`,
      catatan: clampStr(`Impor DPA & ${uniqueSources.length} master sumber dana`, LIMITS.catatan),
      actorUid: actor.uid,
      actorName,
      actorRole: actor.role,
      createdAt: serverTimestamp(),
    });

    return {
      dpaCount: uniqueRows.length,
      opdCount: uniqueOpds.length,
      sourceCount: uniqueSources.length,
    };
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Tahun anggaran tidak valid')) {
      throw error;
    }
    handleFirestoreError(error, currentOp, currentPath);
  }
}

export async function importRealisasiToFirestore(
  rows: ParsedRealisasiRow[],
  opds: { id: string; kodeOpd: string; namaOpd: string }[],
  dpaItems: DpaItem[],
  actor: UserProfile,
  onProgress?: (text: string) => void,
): Promise<{ imported: number }> {
  const uniqueOpds = Array.from(new Map(opds.map((o) => [o.id, o])).values());
  const uniqueRows = Array.from(new Map(rows.map((r) => [r.id, r])).values());

  let currentOp: OperationType = OperationType.LIST;
  let currentPath = 'realisasi';

  try {
    const actorName = clampStr(actor.displayName || actor.email || 'Admin', LIMITS.displayName);

    onProgress?.('Mencocokkan dengan pembanding DPA...');
    const byCode = new Map<string, Set<string>>();
    const byName = new Map<string, Set<string>>();
    const normCode = (s: string) => s.toUpperCase().replace(/\s+/g, '').trim();
    const normName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const add = (m: Map<string, Set<string>>, k: string, v: string) => {
      if (!v) return;
      let set = m.get(k);
      if (!set) {
        set = new Set();
        m.set(k, set);
      }
      set.add(v);
    };
    for (const d of dpaItems) {
      if (d.kodeOpd && d.kodeSubKeg && d.kodeAkun) {
        add(byCode, `${normCode(d.kodeOpd)}|${normCode(d.kodeSubKeg)}|${normCode(d.kodeAkun)}`, d.sumberDana);
      }
      if (d.namaOpd && d.namaSubKeg && d.namaAkun) {
        add(byName, `${normName(d.namaOpd)}|${normName(d.namaSubKeg)}|${normName(d.namaAkun)}`, d.sumberDana);
      }
    }

    currentOp = OperationType.LIST;
    currentPath = 'opdList / realisasi';
    const [existingOpds, existingRlIds] = await Promise.all([
      fetchAllOpdMap(),
      fetchAllDocIds('realisasi', 2500, (n) => {
        if (n > 0 && n % 2500 === 0) {
          onProgress?.(`Memeriksa data realisasi tersimpan (${n.toLocaleString('id-ID')} baris)...`);
        }
      }),
    ]);

    const opdsToWrite = uniqueOpds.filter(
      (o) => existingOpds.get(o.id) !== clampStr(o.namaOpd, LIMITS.namaOpd),
    );
    if (opdsToWrite.length) {
      currentOp = OperationType.WRITE;
      currentPath = 'opdList';
      for (const chunk of chunkArray(opdsToWrite, 400)) {
        const batch = writeBatch(db);
        for (const o of chunk) {
          const ref = doc(db, 'opdList', o.id);
          const kodeOpd = clampStr(o.kodeOpd, LIMITS.kodeOpd) || 'UMUM';
          const namaOpd = clampStr(o.namaOpd, LIMITS.namaOpd) || kodeOpd;
          if (existingOpds.has(o.id)) {
            batch.update(ref, {
              kodeOpd,
              namaOpd,
              updatedAt: serverTimestamp(),
            });
          } else {
            batch.set(ref, {
              kodeOpd,
              namaOpd,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
        await batch.commit();
      }
    }

    currentOp = OperationType.WRITE;
    currentPath = 'realisasi';
    let savedRl = 0;

    const writeRlChunk = async (chunk: ParsedRealisasiRow[], knownExisting: Set<string>) => {
      const batch = writeBatch(db);
      for (const r of chunk) {
        let matched = byCode.get(`${normCode(r.kodeOpd)}|${normCode(r.kodeSubKeg)}|${normCode(r.kodeAkun)}`);
        if (!matched) {
          matched = byName.get(`${normName(r.namaOpd)}|${normName(r.namaSubKeg)}|${normName(r.namaAkun)}`);
        }
        const dpaSources = matched
          ? Array.from(matched)
              .slice(0, 10)
              .map((s) => clampStr(s, LIMITS.sumberDana))
          : [];
        const dpaSumberDana = clampStr(dpaSources.join('; '), LIMITS.dpaSumberDana);

        const ref = doc(db, 'realisasi', r.id);
        if (knownExisting.has(r.id)) {
          batch.update(ref, {
            tanggalSp2d: clampStr(r.tanggalSp2d, LIMITS.tanggalSp2d),
            bulan: r.bulan,
            bulanIndex: r.bulanIndex,
            tahun: r.tahun,
            namaOpd: clampStr(r.namaOpd, LIMITS.namaOpd),
            kodeSubKeg: clampStr(r.kodeSubKeg, LIMITS.kodeSubKeg),
            namaSubKeg: clampStr(r.namaSubKeg, LIMITS.namaSubKeg),
            kodeAkun: clampStr(r.kodeAkun, LIMITS.kodeAkun),
            namaAkun: clampStr(r.namaAkun, LIMITS.namaAkun),
            uraian: clampStr(r.uraian, LIMITS.uraian),
            nilaiRealisasi: Number.isFinite(r.nilaiRealisasi) ? r.nilaiRealisasi : 0,
            dpaSumberDana,
            dpaSources,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(ref, {
            noSp2d: clampStr(r.noSp2d, LIMITS.noSp2d),
            tanggalSp2d: clampStr(r.tanggalSp2d, LIMITS.tanggalSp2d),
            bulan: r.bulan,
            bulanIndex: r.bulanIndex,
            tahun: r.tahun,
            kodeOpd: clampStr(r.kodeOpd, LIMITS.kodeOpd),
            namaOpd: clampStr(r.namaOpd, LIMITS.namaOpd),
            kodeSubKeg: clampStr(r.kodeSubKeg, LIMITS.kodeSubKeg),
            namaSubKeg: clampStr(r.namaSubKeg, LIMITS.namaSubKeg),
            kodeAkun: clampStr(r.kodeAkun, LIMITS.kodeAkun),
            namaAkun: clampStr(r.namaAkun, LIMITS.namaAkun),
            uraian: clampStr(r.uraian, LIMITS.uraian),
            nilaiRealisasi: Number.isFinite(r.nilaiRealisasi) ? r.nilaiRealisasi : 0,
            dpaSumberDana,
            dpaSources,
            sumberDanaOpd: '',
            sumberDanaPerbend: '',
            sumberDanaKasda: '',
            sumberDanaFinal: '',
            statusRekon: 'MENUNGGU',
            isLocked: false,
            baRekonId: '',
            catatanRekon: '',
            opdUpdatedBy: '',
            perbendUpdatedBy: '',
            kasdaUpdatedBy: '',
            rekonUpdatedBy: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
    };

    for (const chunk of chunkArray(uniqueRows, 400)) {
      try {
        await writeRlChunk(chunk, existingRlIds);
      } catch (chunkErr) {
        if (!isPermissionDeniedError(chunkErr)) throw chunkErr;
        const snaps = await Promise.all(chunk.map((r) => getDoc(doc(db, 'realisasi', r.id))));
        snaps.forEach((s) => {
          if (s.exists()) existingRlIds.add(s.id);
          else existingRlIds.delete(s.id);
        });
        await writeRlChunk(chunk, existingRlIds);
      }
      savedRl += chunk.length;
      onProgress?.(
        `Menyimpan Realisasi ${savedRl.toLocaleString('id-ID')} / ${uniqueRows.length.toLocaleString('id-ID')} baris...`,
      );
    }

    currentOp = OperationType.CREATE;
    currentPath = 'riwayat';
    await setDoc(doc(db, 'riwayat', makeLogId('imp_rl')), {
      realisasiId: '',
      noSp2d: '',
      kodeOpd: '',
      aksi: 'IMPOR_DATA',
      levelPengisian: 'SISTEM',
      nilaiLama: '',
      nilaiBaru: `${uniqueRows.length} baris realisasi`,
      catatan: clampStr(
        `Impor Realisasi ${Array.from(new Set(uniqueRows.map((x) => `${x.bulan} ${x.tahun}`))).join(', ')}`,
        LIMITS.catatan,
      ),
      actorUid: actor.uid,
      actorName,
      actorRole: actor.role,
      createdAt: serverTimestamp(),
    });

    return { imported: uniqueRows.length };
  } catch (error) {
    handleFirestoreError(error, currentOp, currentPath);
  }
}

/* ================= ROLE FUNDING SOURCE SUBMISSION ================= */
export async function submitRoleFundingSource(
  targetRows: RealisasiItem[],
  sumberDanaValue: string,
  level: InputLevel,
  actor: UserProfile,
  catatan = '',
): Promise<{ updated: number; skippedLocked: number; autoFinalCount: number }> {
  if (actor.role === 'pending') throw new Error('Akun belum aktif.');
  const roleField =
    actor.role === 'opd'
      ? 'sumberDanaOpd'
      : actor.role === 'perbend'
        ? 'sumberDanaPerbend'
        : actor.role === 'kasda'
          ? 'sumberDanaKasda'
          : null;

  if (!roleField) {
    throw new Error('Role Admin tidak mengisi kolom versi OPD/Perbend/Kasda secara langsung.');
  }

  const cleanVal = clampStr(sumberDanaValue, LIMITS.sumberDana);
  if (!cleanVal) throw new Error('Sumber dana wajib dipilih dari data DPA.');

  const aksi: RiwayatAksi =
    actor.role === 'opd' ? 'ISI_OPD' : actor.role === 'perbend' ? 'ISI_PERBEND' : 'ISI_KASDA';

  const eligible: RealisasiItem[] = [];
  let skippedLocked = 0;
  for (const r of targetRows) {
    if (r.isLocked || r.statusRekon === 'FINAL_REKON') {
      skippedLocked++;
      continue;
    }
    eligible.push(r);
  }

  let autoFinalCount = 0;
  try {
    for (const chunk of chunkArray(eligible, 120)) {
      const batch = writeBatch(db);
      for (const r of chunk) {
        const nextOpd = roleField === 'sumberDanaOpd' ? cleanVal : r.sumberDanaOpd;
        const nextPerbend = roleField === 'sumberDanaPerbend' ? cleanVal : r.sumberDanaPerbend;
        const nextKasda = roleField === 'sumberDanaKasda' ? cleanVal : r.sumberDanaKasda;
        const oldVal =
          roleField === 'sumberDanaOpd'
            ? r.sumberDanaOpd
            : roleField === 'sumberDanaPerbend'
              ? r.sumberDanaPerbend
              : r.sumberDanaKasda;

        const { statusRekon, sumberDanaFinal } = computeRekonOutcome(nextOpd, nextPerbend, nextKasda);
        if (statusRekon === 'FINAL_OTOMATIS') autoFinalCount++;

        const updatePayload: Record<string, unknown> = {
          [roleField]: cleanVal,
          statusRekon,
          sumberDanaFinal,
          updatedAt: serverTimestamp(),
        };
        if (roleField === 'sumberDanaOpd') updatePayload.opdUpdatedBy = actor.uid;
        if (roleField === 'sumberDanaPerbend') updatePayload.perbendUpdatedBy = actor.uid;
        if (roleField === 'sumberDanaKasda') updatePayload.kasdaUpdatedBy = actor.uid;

        batch.update(doc(db, 'realisasi', r.id), updatePayload);

        batch.set(doc(db, 'riwayat', makeLogId('isi')), {
          realisasiId: r.id,
          noSp2d: r.noSp2d,
          kodeOpd: r.kodeOpd,
          aksi,
          levelPengisian: level,
          nilaiLama: clampStr(oldVal, LIMITS.sumberDana),
          nilaiBaru: cleanVal,
          catatan: clampStr(
            catatan || `Pengisian via level ${level}${statusRekon === 'FINAL_OTOMATIS' ? ' (Final Otomatis)' : ''}`,
            LIMITS.catatan,
          ),
          actorUid: actor.uid,
          actorName: clampStr(actor.displayName, LIMITS.displayName),
          actorRole: actor.role,
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
    return { updated: eligible.length, skippedLocked, autoFinalCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'realisasi');
  }
}

/* ================= SP2D LOCK / UNLOCK ================= */
export async function toggleSp2dLock(
  rowsForSp2d: RealisasiItem[],
  lock: boolean,
  reason: string,
  actor: UserProfile,
): Promise<void> {
  if (!rowsForSp2d.length) return;
  const noSp2d = rowsForSp2d[0].noSp2d;
  const kodeOpd = rowsForSp2d[0].kodeOpd;
  const lockId = sanitizeDocId(`lk_${hashKey(noSp2d)}`, LIMITS.docId);

  try {
    const lockRef = doc(db, 'sp2dLocks', lockId);
    const lockSnap = await getDoc(lockRef);
    if (!lockSnap.exists()) {
      await setDoc(lockRef, {
        noSp2d: clampStr(noSp2d, LIMITS.noSp2d),
        kodeOpd: clampStr(kodeOpd, LIMITS.kodeOpd),
        isLocked: lock,
        lockedBy: actor.uid,
        lockedReason: clampStr(reason || (lock ? 'Dikunci untuk rekonsiliasi' : 'Dibuka oleh Admin'), LIMITS.lockedReason),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(lockRef, {
        isLocked: lock,
        lockedBy: actor.uid,
        lockedReason: clampStr(reason || (lock ? 'Dikunci untuk rekonsiliasi' : 'Dibuka oleh Admin'), LIMITS.lockedReason),
        updatedAt: serverTimestamp(),
      });
    }

    for (const chunk of chunkArray(rowsForSp2d, 150)) {
      const batch = writeBatch(db);
      for (const r of chunk) {
        batch.update(doc(db, 'realisasi', r.id), {
          isLocked: lock,
          updatedAt: serverTimestamp(),
        });
      }
      batch.set(doc(db, 'riwayat', makeLogId('lk')), {
        realisasiId: rowsForSp2d[0].id,
        noSp2d,
        kodeOpd,
        aksi: lock ? 'KUNCI_SP2D' : 'BUKA_KUNCI',
        levelPengisian: 'SP2D',
        nilaiLama: lock ? 'TERBUKA' : 'TERKUNCI',
        nilaiBaru: lock ? 'TERKUNCI' : 'TERBUKA',
        catatan: clampStr(reason || (lock ? 'SP2D dikunci' : 'Kunci SP2D dibuka'), LIMITS.catatan),
        actorUid: actor.uid,
        actorName: clampStr(actor.displayName, LIMITS.displayName),
        actorRole: actor.role,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `sp2dLocks/${lockId}`);
  }
}

/* ================= RECONCILIATION DECISION (PRESERVES ROLE INPUTS!) ================= */
export async function decideReconciliation(
  row: RealisasiItem,
  finalSumberDana: string,
  catatanRekon: string,
  actor: UserProfile,
): Promise<void> {
  if (row.statusRekon !== 'PERLU_REKON') {
    throw new Error('Hanya baris berstatus Perlu Rekon yang diputuskan lewat rekonsiliasi.');
  }
  const cleanFinal = clampStr(finalSumberDana, LIMITS.sumberDana);
  if (!cleanFinal) throw new Error('Keputusan Final wajib dipilih dari data DPA.');
  if (!catatanRekon.trim()) throw new Error('Alasan/catatan rekonsiliasi wajib diisi.');

  try {
    const batch = writeBatch(db);
    // CRITICAL: Only updates Final outcome fields — NEVER modifies sumberDanaOpd/Perbend/Kasda!
    batch.update(doc(db, 'realisasi', row.id), {
      sumberDanaFinal: cleanFinal,
      statusRekon: 'FINAL_REKON',
      baRekonId: row.baRekonId || '',
      catatanRekon: clampStr(catatanRekon, LIMITS.catatan),
      rekonUpdatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'riwayat', makeLogId('rekon')), {
      realisasiId: row.id,
      noSp2d: row.noSp2d,
      kodeOpd: row.kodeOpd,
      aksi: 'KEPUTUSAN_REKON',
      levelPengisian: 'REKENING',
      nilaiLama: `OPD:${row.sumberDanaOpd} | Prb:${row.sumberDanaPerbend} | Ksd:${row.sumberDanaKasda}`.slice(0, LIMITS.sumberDana),
      nilaiBaru: cleanFinal,
      catatan: clampStr(catatanRekon, LIMITS.catatan),
      actorUid: actor.uid,
      actorName: clampStr(actor.displayName, LIMITS.displayName),
      actorRole: actor.role,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `realisasi/${row.id}`);
  }
}

/* ================= AUTO BA REKON GENERATOR ================= */
export async function generateBaRekon(params: {
  rows: RealisasiItem[];
  bulan: string;
  tahun: number;
  kodeOpd: string;
  namaOpd: string;
  penandatanganOpd: string;
  penandatanganPerbend: string;
  penandatanganKasda: string;
  penandatanganAdmin: string;
  catatan: string;
  existingCount: number;
  actor: UserProfile;
}): Promise<string> {
  const { rows, bulan, tahun, kodeOpd, namaOpd, actor } = params;
  const eligible = rows.filter(
    (r) => r.statusRekon === 'FINAL_OTOMATIS' || r.statusRekon === 'FINAL_REKON',
  );
  if (!eligible.length) {
    throw new Error('Belum ada baris Final Otomatis atau Final Rekon untuk dibuatkan Berita Acara.');
  }

  const baId = sanitizeDocId(`ba_${tahun}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, LIMITS.docId);
  const nomorBa = buildNomorBa(tahun, params.existingCount + 1, kodeOpd || undefined);
  const jumlahSamaOtomatis = eligible.filter((r) => r.statusRekon === 'FINAL_OTOMATIS').length;
  const jumlahSelisih = eligible.filter((r) => r.statusRekon === 'FINAL_REKON').length;
  const totalNilai = eligible.reduce((sum, r) => sum + (Number(r.nilaiRealisasi) || 0), 0);

  try {
    await setDoc(doc(db, 'baRekon', baId), {
      nomorBa: clampStr(nomorBa, LIMITS.nomorBa),
      judul: clampStr(
        `Berita Acara Rekonsiliasi Sumber Dana ${bulan} ${tahun}${namaOpd ? ` - ${namaOpd}` : ''}`,
        LIMITS.judulBa,
      ),
      tanggalBa: todayIso(),
      bulan: clampStr(bulan, 40),
      tahun,
      kodeOpd: clampStr(kodeOpd, LIMITS.kodeOpd),
      namaOpd: clampStr(namaOpd, LIMITS.namaOpd),
      statusBa: 'DRAFT',
      jumlahBaris: eligible.length,
      jumlahSamaOtomatis,
      jumlahSelisih,
      totalNilai,
      penandatanganOpd: clampStr(params.penandatanganOpd, LIMITS.penandatangan),
      penandatanganPerbend: clampStr(params.penandatanganPerbend, LIMITS.penandatangan),
      penandatanganKasda: clampStr(params.penandatanganKasda, LIMITS.penandatangan),
      penandatanganAdmin: clampStr(params.penandatanganAdmin, LIMITS.penandatangan),
      catatan: clampStr(params.catatan, LIMITS.catatanBa),
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    for (const chunk of chunkArray(eligible, 150)) {
      const batch = writeBatch(db);
      for (const r of chunk) {
        const itemId = sanitizeDocId(`it_${r.id}`, LIMITS.docId);
        batch.set(doc(db, 'baRekon', baId, 'items', itemId), {
          realisasiId: r.id,
          noSp2d: r.noSp2d,
          bulan: r.bulan,
          kodeOpd: r.kodeOpd,
          namaOpd: r.namaOpd,
          kodeSubKeg: r.kodeSubKeg,
          namaSubKeg: r.namaSubKeg,
          kodeAkun: r.kodeAkun,
          namaAkun: r.namaAkun,
          nilaiRealisasi: r.nilaiRealisasi,
          dpaSumberDana: r.dpaSumberDana,
          sumberDanaOpd: r.sumberDanaOpd,
          sumberDanaPerbend: r.sumberDanaPerbend,
          sumberDanaKasda: r.sumberDanaKasda,
          sumberDanaFinal: r.sumberDanaFinal,
          statusRekon: r.statusRekon,
          alasanRekon: clampStr(r.catatanRekon || (r.statusRekon === 'FINAL_OTOMATIS' ? 'Sama di ketiga role' : ''), LIMITS.catatan),
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    await setDoc(doc(db, 'riwayat', makeLogId('ba')), {
      realisasiId: '',
      noSp2d: '',
      kodeOpd: clampStr(kodeOpd, LIMITS.kodeOpd),
      aksi: 'BA_REKON',
      levelPengisian: 'SISTEM',
      nilaiLama: '',
      nilaiBaru: clampStr(nomorBa, LIMITS.sumberDana),
      catatan: clampStr(`BA Rekon otomatis (${eligible.length} baris, ${jumlahSelisih} hasil rekon selisih)`, LIMITS.catatan),
      actorUid: actor.uid,
      actorName: clampStr(actor.displayName, LIMITS.displayName),
      actorRole: actor.role,
      createdAt: serverTimestamp(),
    });

    return baId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `baRekon/${baId}`);
  }
}

export async function finalizeBaRekon(baId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'baRekon', baId), {
      statusBa: 'FINAL',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `baRekon/${baId}`);
  }
}

/* ================= DEMO / STARTER DATA SEEDING (EXPLICIT ADMIN ACTION) ================= */
export async function seedSampleDataset(actor: UserProfile): Promise<void> {
  const tahun = new Date().getFullYear();
  const sampleOpds = [
    { id: 'opd_101', kodeOpd: '1.01.01', namaOpd: 'Dinas Pendidikan dan Kebudayaan' },
    { id: 'opd_102', kodeOpd: '1.02.01', namaOpd: 'Dinas Kesehatan' },
    { id: 'opd_103', kodeOpd: '1.03.01', namaOpd: 'Dinas Pekerjaan Umum dan Penataan Ruang' },
  ];
  const sampleSources = [
    { id: `sd_${tahun}_dau`, namaSumber: 'Dana Alokasi Umum (DAU)', tahun },
    { id: `sd_${tahun}_dau_sg`, namaSumber: 'DAU Specific Grant', tahun },
    { id: `sd_${tahun}_dak_f`, namaSumber: 'DAK Fisik', tahun },
    { id: `sd_${tahun}_dak_nf`, namaSumber: 'DAK Non Fisik (BOK/BOS)', tahun },
    { id: `sd_${tahun}_pad`, namaSumber: 'Pendapatan Asli Daerah (PAD)', tahun },
    { id: `sd_${tahun}_dbh`, namaSumber: 'Dana Bagi Hasil (DBH)', tahun },
  ];
  const sampleDpa: ParsedDpaRow[] = [
    {
      id: 'dpa_smp_1',
      kodeOpd: '1.01.01',
      namaOpd: 'Dinas Pendidikan dan Kebudayaan',
      kodeSubKeg: '1.01.02.2.01.0006',
      namaSubKeg: 'Pembangunan Ruang Kelas Baru',
      kodeAkun: '5.2.03.01.01.0001',
      namaAkun: 'Belanja Modal Bangunan Gedung',
      sumberDana: 'DAK Fisik',
      pagu: 1200000000,
      tahun,
    },
    {
      id: 'dpa_smp_2',
      kodeOpd: '1.01.01',
      namaOpd: 'Dinas Pendidikan dan Kebudayaan',
      kodeSubKeg: '1.01.02.2.01.0006',
      namaSubKeg: 'Pembangunan Ruang Kelas Baru',
      kodeAkun: '5.2.03.01.01.0001',
      namaAkun: 'Belanja Modal Bangunan Gedung',
      sumberDana: 'Dana Alokasi Umum (DAU)',
      pagu: 450000000,
      tahun,
    },
    {
      id: 'dpa_smp_3',
      kodeOpd: '1.02.01',
      namaOpd: 'Dinas Kesehatan',
      kodeSubKeg: '1.02.02.2.02.0011',
      namaSubKeg: 'Operasional Pelayanan Puskesmas',
      kodeAkun: '5.1.02.01.01.0037',
      namaAkun: 'Belanja Obat-Obatan dan BMHP',
      sumberDana: 'DAK Non Fisik (BOK/BOS)',
      pagu: 800000000,
      tahun,
    },
    {
      id: 'dpa_smp_4',
      kodeOpd: '1.03.01',
      namaOpd: 'Dinas Pekerjaan Umum dan Penataan Ruang',
      kodeSubKeg: '1.03.10.2.01.0015',
      namaSubKeg: 'Rekonstruksi Jalan Kabupaten',
      kodeAkun: '5.2.04.01.01.0003',
      namaAkun: 'Belanja Modal Jalan Kabupaten',
      sumberDana: 'Dana Bagi Hasil (DBH)',
      pagu: 2400000000,
      tahun,
    },
  ];

  await importDpaToFirestore(sampleDpa, sampleOpds, sampleSources, actor);

  try {
    const batch = writeBatch(db);
    const items = [
      {
        id: 'rl_sample_001',
        noSp2d: 'SP2D/001/LS/DIKBUD/2026',
        tanggalSp2d: `${tahun}-01-18`,
        bulan: 'Januari',
        bulanIndex: 1,
        tahun,
        kodeOpd: '1.01.01',
        namaOpd: 'Dinas Pendidikan dan Kebudayaan',
        kodeSubKeg: '1.01.02.2.01.0006',
        namaSubKeg: 'Pembangunan Ruang Kelas Baru',
        kodeAkun: '5.2.03.01.01.0001',
        namaAkun: 'Belanja Modal Bangunan Gedung',
        uraian: 'Termin I Pembangunan RKB SDN 1 Mamuju',
        nilaiRealisasi: 325000000,
        dpaSumberDana: 'DAK Fisik; Dana Alokasi Umum (DAU)',
        dpaSources: ['DAK Fisik', 'Dana Alokasi Umum (DAU)'],
        sumberDanaOpd: 'DAK Fisik',
        sumberDanaPerbend: 'DAK Fisik',
        sumberDanaKasda: 'DAK Fisik',
        sumberDanaFinal: 'DAK Fisik',
        statusRekon: 'FINAL_OTOMATIS',
        isLocked: true,
        baRekonId: '',
        catatanRekon: '',
      },
      {
        id: 'rl_sample_002',
        noSp2d: 'SP2D/002/LS/DIKBUD/2026',
        tanggalSp2d: `${tahun}-01-24`,
        bulan: 'Januari',
        bulanIndex: 1,
        tahun,
        kodeOpd: '1.01.01',
        namaOpd: 'Dinas Pendidikan dan Kebudayaan',
        kodeSubKeg: '1.01.02.2.01.0006',
        namaSubKeg: 'Pembangunan Ruang Kelas Baru',
        kodeAkun: '5.2.03.01.01.0001',
        namaAkun: 'Belanja Modal Bangunan Gedung',
        uraian: 'Termin II Pendampingan RKB SDN 1 Mamuju',
        nilaiRealisasi: 148500000,
        dpaSumberDana: 'DAK Fisik; Dana Alokasi Umum (DAU)',
        dpaSources: ['DAK Fisik', 'Dana Alokasi Umum (DAU)'],
        sumberDanaOpd: 'Dana Alokasi Umum (DAU)',
        sumberDanaPerbend: 'DAK Fisik',
        sumberDanaKasda: 'Dana Alokasi Umum (DAU)',
        sumberDanaFinal: '',
        statusRekon: 'PERLU_REKON',
        isLocked: false,
        baRekonId: '',
        catatanRekon: '',
      },
      {
        id: 'rl_sample_003',
        noSp2d: 'SP2D/014/GU/DINKES/2026',
        tanggalSp2d: `${tahun}-02-11`,
        bulan: 'Februari',
        bulanIndex: 2,
        tahun,
        kodeOpd: '1.02.01',
        namaOpd: 'Dinas Kesehatan',
        kodeSubKeg: '1.02.02.2.02.0011',
        namaSubKeg: 'Operasional Pelayanan Puskesmas',
        kodeAkun: '5.1.02.01.01.0037',
        namaAkun: 'Belanja Obat-Obatan dan BMHP',
        uraian: 'Pengadaan Obat Esensial Puskesmas Triwulan I',
        nilaiRealisasi: 215400000,
        dpaSumberDana: 'DAK Non Fisik (BOK/BOS)',
        dpaSources: ['DAK Non Fisik (BOK/BOS)'],
        sumberDanaOpd: 'DAK Non Fisik (BOK/BOS)',
        sumberDanaPerbend: '',
        sumberDanaKasda: '',
        sumberDanaFinal: '',
        statusRekon: 'MENUNGGU',
        isLocked: false,
        baRekonId: '',
        catatanRekon: '',
      },
      {
        id: 'rl_sample_004',
        noSp2d: 'SP2D/027/LS/PUPR/2026',
        tanggalSp2d: `${tahun}-02-20`,
        bulan: 'Februari',
        bulanIndex: 2,
        tahun,
        kodeOpd: '1.03.01',
        namaOpd: 'Dinas Pekerjaan Umum dan Penataan Ruang',
        kodeSubKeg: '1.03.10.2.01.0015',
        namaSubKeg: 'Rekonstruksi Jalan Kabupaten',
        kodeAkun: '5.2.04.01.01.0003',
        namaAkun: 'Belanja Modal Jalan Kabupaten',
        uraian: 'Uang Muka Rekonstruksi Jalan Poros Kalukku',
        nilaiRealisasi: 640000000,
        dpaSumberDana: 'Dana Bagi Hasil (DBH)',
        dpaSources: ['Dana Bagi Hasil (DBH)'],
        sumberDanaOpd: 'Dana Bagi Hasil (DBH)',
        sumberDanaPerbend: 'Dana Alokasi Umum (DAU)',
        sumberDanaKasda: 'Pendapatan Asli Daerah (PAD)',
        sumberDanaFinal: '',
        statusRekon: 'PERLU_REKON',
        isLocked: false,
        baRekonId: '',
        catatanRekon: '',
      },
    ];
    for (const item of items) {
      const { id, ...fields } = item;
      const ref = doc(db, 'realisasi', id);
      const snap = await getDoc(ref);
      const roleMeta = {
        opdUpdatedBy: fields.sumberDanaOpd ? actor.uid : '',
        perbendUpdatedBy: fields.sumberDanaPerbend ? actor.uid : '',
        kasdaUpdatedBy: fields.sumberDanaKasda ? actor.uid : '',
        rekonUpdatedBy: '',
        updatedAt: serverTimestamp(),
      };
      if (snap.exists()) {
        const { noSp2d: _s, kodeOpd: _o, ...updatable } = fields;
        batch.update(ref, { ...updatable, ...roleMeta });
      } else {
        batch.set(ref, { ...fields, ...roleMeta, createdAt: serverTimestamp() });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'realisasi');
  }
}

export async function deleteRealisasiByIds(
  ids: string[],
  label: string,
  actor: UserProfile,
): Promise<number> {
  if (!ids.length) return 0;
  try {
    for (const chunk of chunkArray(ids, 400)) {
      const batch = writeBatch(db);
      for (const id of chunk) {
        batch.delete(doc(db, 'realisasi', id));
      }
      await batch.commit();
    }
    await setDoc(doc(db, 'riwayat', makeLogId('del_rl')), {
      realisasiId: '',
      noSp2d: '',
      kodeOpd: '',
      aksi: 'IMPOR_DATA',
      levelPengisian: 'SISTEM',
      nilaiLama: `${ids.length} baris`,
      nilaiBaru: 'DIHAPUS',
      catatan: clampStr(`Hapus data realisasi: ${label}`, LIMITS.catatan),
      actorUid: actor.uid,
      actorName: clampStr(actor.displayName || actor.email || 'Admin', LIMITS.displayName),
      actorRole: actor.role,
      createdAt: serverTimestamp(),
    });
    return ids.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'realisasi');
  }
}

export async function deleteSampleDataset(actor: UserProfile): Promise<{ deletedRealisasi: number; deletedDpa: number }> {
  const sampleRlIds = ['rl_sample_001', 'rl_sample_002', 'rl_sample_003', 'rl_sample_004'];
  const sampleDpaIds = ['dpa_smp_1', 'dpa_smp_2', 'dpa_smp_3', 'dpa_smp_4'];
  try {
    const batch = writeBatch(db);
    for (const id of sampleRlIds) batch.delete(doc(db, 'realisasi', id));
    for (const id of sampleDpaIds) batch.delete(doc(db, 'dpaItems', id));
    await batch.commit();
    await setDoc(doc(db, 'riwayat', makeLogId('del_smp')), {
      realisasiId: '',
      noSp2d: '',
      kodeOpd: '',
      aksi: 'IMPOR_DATA',
      levelPengisian: 'SISTEM',
      nilaiLama: 'Data contoh',
      nilaiBaru: 'DIHAPUS',
      catatan: clampStr('Menghapus data contoh APBD (rl_sample_* & dpa_smp_*)', LIMITS.catatan),
      actorUid: actor.uid,
      actorName: clampStr(actor.displayName || actor.email || 'Admin', LIMITS.displayName),
      actorRole: actor.role,
      createdAt: serverTimestamp(),
    });
    return { deletedRealisasi: sampleRlIds.length, deletedDpa: sampleDpaIds.length };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'realisasi');
  }
}
