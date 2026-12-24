import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import { createServer as createViteServer } from 'vite';
import { db } from './src/db/index.ts';
import {
  baRekon,
  baRekonItems,
  dpaItems,
  localAccounts,
  localSessions,
  masterSumberDana,
  opdList,
  realisasi,
  riwayat,
  sp2dLocks,
  users,
} from './src/db/schema.ts';
import { isStaffAllOpd, requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  DUMMY_PASSWORD_HASH,
  createSessionToken,
  hashPassword,
  isValidUsername,
  makeOpdUsername,
  normalizeUsername,
  verifyPassword,
} from './src/lib/localAuth.ts';
import { buildNomorBa, clampStr, computeRekonOutcome, hashKey, sanitizeDocId, todayIso } from './src/lib/reconcile.ts';
import { LIMITS, type BaSignerInfo, type BaSigners } from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env['PORT']) || 3000;
const IS_PROD = process.env['NODE_ENV'] === 'production';

function makeLogId(prefix = 'log'): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return sanitizeDocId(`${prefix}_${Date.now()}_${rand}`, LIMITS.docId);
}

function chunkArray<T>(arr: T[], size = 400): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

function sendDbError(res: Response, label: string, error: unknown): void {
  console.error(`${label}:`, error);
  res.status(500).json({ error: 'Terjadi gangguan pada database. Silakan coba beberapa saat lagi.' });
}

function normCode(s: string): string {
  return s.toUpperCase().replace(/\s+/g, '').trim();
}

function normName(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

const SUMMARY_LABELS = new Set([
  'jumlah',
  'total',
  'subtotal',
  'sub total',
  'grand total',
  'jumlah total',
  'jumlah seluruhnya',
  'total keseluruhan',
]);

function isSummaryLabel(s: unknown): boolean {
  if (typeof s !== 'string') return false;
  return SUMMARY_LABELS.has(s.toLowerCase().replace(/\s+/g, ' ').trim());
}

function requireActive(req: AuthRequest, res: Response): boolean {
  if (!req.profile || req.profile.role === 'pending') {
    res.status(403).json({ error: 'Akun belum ditetapkan perannya oleh Administrator Sistem.' });
    return false;
  }
  return true;
}

function requireAdmin(req: AuthRequest, res: Response): boolean {
  if (!req.profile || req.profile.role !== 'admin') {
    res.status(403).json({ error: 'Akses khusus Administrator Sistem.' });
    return false;
  }
  return true;
}

function requireStaff(req: AuthRequest, res: Response): boolean {
  if (!req.profile || !isStaffAllOpd(req.profile.role)) {
    res.status(403).json({ error: 'Akses khusus Administrator Sistem, Perbendaharaan, atau Kas Daerah.' });
    return false;
  }
  return true;
}

function requireRealAdmin(req: AuthRequest, res: Response): boolean {
  if (!req.realProfile || req.realProfile.role !== 'admin' || req.realProfile.isLocalAccount) {
    res.status(403).json({ error: 'Akses khusus Administrator Sistem utama (Google).' });
    return false;
  }
  return true;
}

const THREE_ROLES = ['opd', 'perbend', 'kasda'] as const;
type TriRole = (typeof THREE_ROLES)[number];

function requireTriRole(req: AuthRequest, res: Response): TriRole | null {
  const role = req.profile?.role;
  if (role !== 'opd' && role !== 'perbend' && role !== 'kasda') {
    res.status(403).json({
      error: 'Keputusan sumber dana hanya dilakukan oleh ketiga peran operasional (Perangkat Daerah, Perbendaharaan, Kas Daerah) tanpa campur tangan Administrator Sistem.',
    });
    return null;
  }
  return role;
}

function formatActorLabel(actor: { displayName?: string; email?: string; nip?: string }): string {
  const base = String(actor.displayName || actor.email || 'Pengguna')
    .replace(/^\[(?:Uji|Simulasi) [^\]]+\]\s*/i, '')
    .trim();
  const nip = String(actor.nip || '').trim();
  return clampStr(nip ? `${base} (NIP ${nip})` : base, LIMITS.displayName);
}

type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type DbConn = typeof db | DbTx;

interface ProfileLite {
  uid: string;
  role: string;
  kodeOpd: string;
  namaOpd: string;
  displayName: string;
  nip: string;
  jabatan: string;
  pangkatGolongan: string;
}

function cleanPersonName(rawName: string, nip: string, jabatan: string, namaOpd: string): string {
  const cleaned = (rawName || '')
    .replace(/^\[(?:Uji|Simulasi) [^\]]+\]\s*/i, '')
    .replace(/\s*\(Sementara\)\s*$/i, '')
    .trim();
  if (!cleaned) return '';
  const low = cleaned.toLowerCase();
  const isGenericPlaceholder =
    low === 'perbendaharaan' ||
    low === 'kasda' ||
    low === 'kas daerah' ||
    low === 'opd' ||
    low === 'pengguna' ||
    (!!namaOpd && low === namaOpd.toLowerCase().trim());
  if (isGenericPlaceholder && !nip && !jabatan) {
    return '';
  }
  return clampStr(cleaned, LIMITS.penandatangan);
}

function toBaSignerInfo(
  prof: ProfileLite | null,
  role: TriRole,
  fallbackKodeOpd: string,
  fallbackNamaOpd: string,
  manualOverride = '',
): BaSignerInfo {
  const unitKerja =
    role === 'opd'
      ? fallbackNamaOpd || prof?.namaOpd || fallbackKodeOpd || 'Perangkat Daerah'
      : role === 'perbend'
        ? 'Bidang Perbendaharaan'
        : 'Bidang Kas Daerah';
  const defaultJabatan =
    role === 'opd'
      ? 'Pejabat Perwakilan Perangkat Daerah'
      : role === 'perbend'
        ? 'Pejabat Perbendaharaan'
        : 'Pejabat Kas Daerah';

  const profileNama = prof
    ? cleanPersonName(prof.displayName, prof.nip, prof.jabatan, unitKerja)
    : '';
  const nama = clampStr(manualOverride.trim() || profileNama, LIMITS.penandatangan);

  return {
    nama,
    nip: clampStr(prof?.nip || '', LIMITS.nip),
    jabatan: clampStr(prof?.jabatan || defaultJabatan, LIMITS.jabatan),
    pangkatGolongan: clampStr(prof?.pangkatGolongan || '', LIMITS.pangkatGolongan),
    unitKerja: clampStr(unitKerja, LIMITS.namaOpd),
  };
}

async function loadAllProfileLites(conn: DbConn): Promise<ProfileLite[]> {
  const [gRows, lRows] = await Promise.all([
    conn
      .select({
        uid: users.uid,
        role: users.role,
        kodeOpd: users.kodeOpd,
        namaOpd: users.namaOpd,
        displayName: users.displayName,
        nip: users.nip,
        jabatan: users.jabatan,
        pangkatGolongan: users.pangkatGolongan,
      })
      .from(users),
    conn
      .select({
        id: localAccounts.id,
        role: localAccounts.role,
        kodeOpd: localAccounts.kodeOpd,
        namaOpd: localAccounts.namaOpd,
        displayName: localAccounts.displayName,
        nip: localAccounts.nip,
        jabatan: localAccounts.jabatan,
        pangkatGolongan: localAccounts.pangkatGolongan,
        isActive: localAccounts.isActive,
      })
      .from(localAccounts)
      .where(eq(localAccounts.isActive, true)),
  ]);

  return [
    ...gRows.map((u) => ({
      uid: u.uid,
      role: u.role,
      kodeOpd: u.kodeOpd,
      namaOpd: u.namaOpd,
      displayName: u.displayName,
      nip: u.nip,
      jabatan: u.jabatan,
      pangkatGolongan: u.pangkatGolongan,
    })),
    ...lRows.map((l) => ({
      uid: `local:${l.id}`,
      role: l.role,
      kodeOpd: l.kodeOpd,
      namaOpd: l.namaOpd,
      displayName: l.displayName,
      nip: l.nip,
      jabatan: l.jabatan,
      pangkatGolongan: l.pangkatGolongan,
    })),
  ];
}

function profileCompletenessScore(p: ProfileLite): number {
  let score = 0;
  if (p.nip) score += 4;
  if (p.jabatan) score += 3;
  if (p.pangkatGolongan) score += 2;
  if (p.displayName && !/\(Sementara\)\s*$/i.test(p.displayName)) score += 2;
  return score;
}

function pickBestRoleProfile(
  profiles: ProfileLite[],
  role: TriRole,
  actorUid: string,
  kodeOpd: string,
): ProfileLite | null {
  const byActor = actorUid ? profiles.find((p) => p.uid === actorUid) || null : null;
  if (byActor && profileCompletenessScore(byActor) >= 4) return byActor;

  const candidates = profiles.filter((p) => {
    if (p.role !== role) return false;
    if (role === 'opd' && kodeOpd) return p.kodeOpd === kodeOpd;
    return true;
  });
  candidates.sort((a, b) => profileCompletenessScore(b) - profileCompletenessScore(a));
  const best = candidates[0] || null;
  if (byActor && best && profileCompletenessScore(best) > profileCompletenessScore(byActor)) {
    return best;
  }
  return byActor || best;
}

function buildBaSignersFromProfiles(
  profiles: ProfileLite[],
  opts: {
    opdUid?: string;
    perbendUid?: string;
    kasdaUid?: string;
    kodeOpd: string;
    namaOpd: string;
    manualOpd?: string;
    manualPerbend?: string;
    manualKasda?: string;
  },
): BaSigners {
  const pOpd = pickBestRoleProfile(profiles, 'opd', opts.opdUid || '', opts.kodeOpd);
  const pPerbend = pickBestRoleProfile(profiles, 'perbend', opts.perbendUid || '', '');
  const pKasda = pickBestRoleProfile(profiles, 'kasda', opts.kasdaUid || '', '');

  return {
    opd: toBaSignerInfo(pOpd, 'opd', opts.kodeOpd, opts.namaOpd, opts.manualOpd),
    perbend: toBaSignerInfo(pPerbend, 'perbend', '', '', opts.manualPerbend),
    kasda: toBaSignerInfo(pKasda, 'kasda', '', '', opts.manualKasda),
  };
}

function formatSignerSummary(s: BaSignerInfo): string {
  if (!s.nama) return '';
  return clampStr(s.nip ? `${s.nama} (NIP ${s.nip})` : s.nama, LIMITS.penandatangan);
}

async function maybeAutoCreateMonthlyBa(
  tx: DbTx,
  scopes: Array<{ tahun: number; bulanIndex: number; bulan: string; kodeOpd: string; namaOpd: string }>,
): Promise<number> {
  const uniqueScopes = Array.from(
    new Map(scopes.map((s) => [`${s.tahun}|${s.bulanIndex}|${s.kodeOpd}`, s])).values(),
  );
  let generatedCount = 0;
  const profiles = uniqueScopes.length ? await loadAllProfileLites(tx) : [];

  for (const sc of uniqueScopes) {
    if (!sc.kodeOpd || !sc.tahun || !sc.bulanIndex) continue;
    const rows = await tx
      .select()
      .from(realisasi)
      .where(
        and(
          eq(realisasi.tahun, sc.tahun),
          eq(realisasi.bulanIndex, sc.bulanIndex),
          eq(realisasi.kodeOpd, sc.kodeOpd),
        ),
      );
    if (!rows.length) continue;
    const allFinal = rows.every(
      (r) =>
        (r.statusRekon === 'FINAL_OTOMATIS' || r.statusRekon === 'FINAL_REKON') &&
        !!String(r.sumberDanaOpd || '').trim() &&
        !!String(r.sumberDanaPerbend || '').trim() &&
        !!String(r.sumberDanaKasda || '').trim(),
    );
    if (!allFinal) continue;

    const existingBa = await tx
      .select()
      .from(baRekon)
      .where(
        and(
          eq(baRekon.tahun, sc.tahun),
          eq(baRekon.bulan, sc.bulan),
          eq(baRekon.kodeOpd, sc.kodeOpd),
          eq(baRekon.createdBy, 'AUTO_3_ROLE'),
          ne(baRekon.statusBa, 'DIHAPUS'),
        ),
      )
      .limit(1);

    const activeAutoId = existingBa.length > 0 ? existingBa[0].id : '';
    const unassignedRows = rows.filter((r) => !r.baRekonId || (activeAutoId && r.baRekonId === activeAutoId));
    if (!unassignedRows.length) continue;

    const lastOpdUid = [...unassignedRows].reverse().find((r) => r.opdUpdatedBy)?.opdUpdatedBy || '';
    const lastPerbendUid = [...unassignedRows].reverse().find((r) => r.perbendUpdatedBy)?.perbendUpdatedBy || '';
    const lastKasdaUid = [...unassignedRows].reverse().find((r) => r.kasdaUpdatedBy)?.kasdaUpdatedBy || '';

    const signers = buildBaSignersFromProfiles(profiles, {
      opdUid: lastOpdUid,
      perbendUid: lastPerbendUid,
      kasdaUid: lastKasdaUid,
      kodeOpd: sc.kodeOpd,
      namaOpd: sc.namaOpd,
    });
    const ttdOpd = formatSignerSummary(signers.opd);
    const ttdPerbend = formatSignerSummary(signers.perbend);
    const ttdKasda = formatSignerSummary(signers.kasda);

    const jumlahSamaOtomatis = unassignedRows.filter((r) => r.statusRekon === 'FINAL_OTOMATIS').length;
    const jumlahSelisih = unassignedRows.filter((r) => r.statusRekon === 'FINAL_REKON').length;
    const totalNilai = unassignedRows.reduce((s, r) => s + (Number(r.nilaiRealisasi) || 0), 0);

    let baId: string;
    let nomorBa: string;

    if (existingBa.length > 0) {
      baId = existingBa[0].id;
      nomorBa = existingBa[0].nomorBa;
      await tx
        .update(baRekon)
        .set({
          tanggalBa: todayIso(),
          statusBa: 'FINAL',
          jumlahBaris: unassignedRows.length,
          jumlahSamaOtomatis,
          jumlahSelisih,
          totalNilai,
          penandatanganOpd: ttdOpd || existingBa[0].penandatanganOpd,
          penandatanganPerbend: ttdPerbend || existingBa[0].penandatanganPerbend,
          penandatanganKasda: ttdKasda || existingBa[0].penandatanganKasda,
          penandatanganAdmin: '',
          signers,
          updatedAt: new Date(),
        })
        .where(eq(baRekon.id, baId));
      await tx.delete(baRekonItems).where(eq(baRekonItems.baRekonId, baId));
    } else {
      const existingCountRes = await tx.select({ count: sql<number>`count(*)::int` }).from(baRekon);
      const seq = (existingCountRes[0]?.count ?? 0) + 1;
      const baseAutoId = sanitizeDocId(`ba_auto_${sc.tahun}${String(sc.bulanIndex).padStart(2, '0')}_${hashKey(sc.kodeOpd)}`, LIMITS.docId);
      const collision = await tx.select({ id: baRekon.id }).from(baRekon).where(eq(baRekon.id, baseAutoId)).limit(1);
      baId = collision.length
        ? sanitizeDocId(`${baseAutoId}_${Date.now().toString(36)}`, LIMITS.docId)
        : baseAutoId;
      nomorBa = clampStr(buildNomorBa(sc.tahun, seq, sc.kodeOpd), LIMITS.nomorBa);

      await tx.insert(baRekon).values({
        id: baId,
        nomorBa,
        judul: clampStr(
          `Berita Acara Rekonsiliasi Otomatis Tiga Pihak — ${sc.bulan} ${sc.tahun} - ${sc.namaOpd || sc.kodeOpd}`,
          LIMITS.judulBa,
        ),
        tanggalBa: todayIso(),
        bulan: sc.bulan,
        tahun: sc.tahun,
        kodeOpd: sc.kodeOpd,
        namaOpd: sc.namaOpd || sc.kodeOpd,
        statusBa: 'FINAL',
        jumlahBaris: unassignedRows.length,
        jumlahSamaOtomatis,
        jumlahSelisih,
        totalNilai,
        penandatanganOpd: ttdOpd,
        penandatanganPerbend: ttdPerbend,
        penandatanganKasda: ttdKasda,
        penandatanganAdmin: '',
        signers,
        catatan: 'Terbentuk otomatis setelah seluruh transaksi pada bulan dan Perangkat Daerah disepakati oleh tiga pihak (Perangkat Daerah, Perbendaharaan, dan Kas Daerah).',
        createdBy: 'AUTO_3_ROLE',
      });
    }

    const snapshotItems = unassignedRows.map((r) => ({
      id: sanitizeDocId(`it_${baId}_${r.id}`, LIMITS.docId),
      baRekonId: baId,
      realisasiId: r.id,
      noSp2d: r.noSp2d,
      tanggalSp2d: r.tanggalSp2d || '',
      tanggalTransfer: r.tanggalTransfer || '',
      bulan: r.bulan,
      kodeOpd: r.kodeOpd,
      namaOpd: r.namaOpd,
      kodeSubKeg: r.kodeSubKeg,
      namaSubKeg: r.namaSubKeg,
      kodeAkun: r.kodeAkun,
      namaAkun: r.namaAkun,
      uraian: r.uraian || '',
      nilaiRealisasi: r.nilaiRealisasi,
      dpaSumberDana: r.dpaSumberDana,
      sumberDanaOpd: r.sumberDanaOpd,
      sumberDanaPerbend: r.sumberDanaPerbend,
      sumberDanaKasda: r.sumberDanaKasda,
      sumberDanaFinal: r.sumberDanaFinal,
      statusRekon: r.statusRekon,
      alasanRekon: clampStr(
        r.catatanRekon || (r.statusRekon === 'FINAL_OTOMATIS' ? 'Sama di ketiga pihak' : 'Konsensus tiga pihak'),
        LIMITS.catatan,
      ),
    }));
    for (const chunk of chunkArray(snapshotItems, 300)) {
      await tx.insert(baRekonItems).values(chunk).onConflictDoNothing();
    }

    for (const idChunk of chunkArray(unassignedRows.map((r) => r.id), 500)) {
      await tx
        .update(realisasi)
        .set({ baRekonId: baId, updatedAt: new Date() })
        .where(inArray(realisasi.id, idChunk));
    }

    await tx.insert(riwayat).values({
      id: makeLogId('ba_auto'),
      realisasiId: '',
      noSp2d: '',
      kodeOpd: sc.kodeOpd,
      aksi: 'BA_REKON',
      levelPengisian: 'SISTEM',
      nilaiLama: '',
      nilaiBaru: clampStr(nomorBa, LIMITS.sumberDana),
      catatan: clampStr(
        `Berita Acara Rekonsiliasi bulanan otomatis Perangkat Daerah (${sc.bulan} ${sc.tahun}, ${unassignedRows.length} baris, ${jumlahSelisih} konsensus selisih)`,
        LIMITS.catatan,
      ),
      actorUid: 'AUTO_3_ROLE',
      actorName: 'Sistem (Konsensus Tiga Pihak)',
      actorRole: 'sistem',
    });

    generatedCount++;
  }

  return generatedCount;
}

// Simple in-memory rate limiter for local login endpoint
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 15;

function checkLoginRateLimit(key: string): boolean {
  const now = Date.now();
  if (loginAttempts.size > 2000) {
    for (const [k, v] of loginAttempts) {
      if (v.resetAt < now) loginAttempts.delete(k);
    }
  }
  const entry = loginAttempts.get(key);
  if (!entry || entry.resetAt < now) return true;
  return entry.count < LOGIN_MAX_ATTEMPTS;
}

function recordFailedLogin(key: string): void {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || entry.resetAt < now) {
    loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    entry.count++;
  }
}

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '50mb' }));

// Health check
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

// Temporary Local Account Login (no Google required, admin-created accounts only)
app.post('/api/auth/local-login', async (req: Request, res: Response) => {
  const body = req.body as { username?: unknown; password?: unknown };
  const username = typeof body.username === 'string' ? normalizeUsername(body.username) : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!username || !password) {
    res.status(400).json({ error: 'Nama pengguna dan kata sandi wajib diisi.' });
    return;
  }

  const rateKey = `${req.ip || 'unknown'}|${username}`;
  if (!checkLoginRateLimit(rateKey)) {
    res.status(429).json({ error: 'Terlalu banyak percobaan masuk. Coba lagi dalam beberapa menit.' });
    return;
  }

  try {
    const found = await db
      .select()
      .from(localAccounts)
      .where(eq(localAccounts.username, username))
      .limit(1);

    const acc = found[0];
    const hashToCheck = acc ? acc.passwordHash : DUMMY_PASSWORD_HASH;
    const validPassword = verifyPassword(password, hashToCheck);

    if (!acc || !validPassword || !acc.isActive) {
      recordFailedLogin(rateKey);
      res.status(401).json({
        error: acc && !acc.isActive
          ? 'Akun sementara ini sedang dinonaktifkan oleh Administrator Sistem.'
          : 'Nama pengguna atau kata sandi tidak sesuai.',
      });
      return;
    }

    loginAttempts.delete(rateKey);
    const { rawToken, tokenHash, expiresAt } = createSessionToken();

    await db.transaction(async (tx) => {
      await tx.delete(localSessions).where(sql`${localSessions.expiresAt} < now()`);
      await tx.insert(localSessions).values({
        tokenHash,
        accountId: acc.id,
        expiresAt,
      });
    });

    const role = acc.role === 'perbend' || acc.role === 'kasda' || acc.role === 'opd' ? acc.role : 'pending';
    res.json({
      token: rawToken,
      profile: {
        uid: `local:${acc.id}`,
        email: `${acc.username}@lokal`,
        displayName: acc.displayName,
        role,
        kodeOpd: role === 'opd' ? acc.kodeOpd : '',
        namaOpd: role === 'opd' ? acc.namaOpd : '',
        nip: acc.nip || '',
        jabatan: acc.jabatan || '',
        pangkatGolongan: acc.pangkatGolongan || '',
        noHp: acc.noHp || '',
        isLocalAccount: true,
        isSimulating: false,
        realRole: role,
        createdAt: acc.createdAt,
        updatedAt: acc.updatedAt,
      },
    });
  } catch (error) {
    sendDbError(res, 'POST /api/auth/local-login failed', error);
  }
});

// Temporary Local Account Logout
app.post('/api/auth/local-logout', requireAuth, async (req: AuthRequest, res: Response) => {
  if (req.localTokenHash) {
    try {
      await db.delete(localSessions).where(eq(localSessions.tokenHash, req.localTokenHash));
    } catch (error) {
      console.error('POST /api/auth/local-logout cleanup failed:', error);
    }
  }
  res.json({ ok: true });
});

// Current authenticated user profile
app.get('/api/me', requireAuth, (req: AuthRequest, res: Response) => {
  res.json({ profile: req.profile });
});

// Update current authenticated user's own profile (works for Google & local accounts; always targets realProfile)
app.patch('/api/me/profile', requireAuth, async (req: AuthRequest, res: Response) => {
  const real = req.realProfile!;
  const body = req.body as {
    displayName?: unknown;
    nip?: unknown;
    jabatan?: unknown;
    pangkatGolongan?: unknown;
    noHp?: unknown;
  };

  const displayName = clampStr(typeof body.displayName === 'string' ? body.displayName : '', LIMITS.displayName);
  const rawNip = typeof body.nip === 'string' ? body.nip.replace(/\s+/g, '').trim() : '';
  const nip = clampStr(rawNip, LIMITS.nip);
  const jabatan = clampStr(typeof body.jabatan === 'string' ? body.jabatan : '', LIMITS.jabatan);
  const pangkatGolongan = clampStr(typeof body.pangkatGolongan === 'string' ? body.pangkatGolongan : '', LIMITS.pangkatGolongan);
  const noHp = clampStr(typeof body.noHp === 'string' ? body.noHp.replace(/[^\d+\-() ]/g, '').trim() : '', LIMITS.noHp);

  if (!displayName || displayName.length < 2) {
    res.status(400).json({ error: 'Nama lengkap wajib diisi (minimal 2 karakter).' });
    return;
  }
  if (nip && !/^\d{6,25}$/.test(nip)) {
    res.status(400).json({ error: 'NIP harus berisi angka saja (contoh: 198501012010011001).' });
    return;
  }
  if (noHp && noHp.replace(/\D/g, '').length < 8) {
    res.status(400).json({ error: 'Nomor HP / WhatsApp tidak valid (minimal 8 digit).' });
    return;
  }

  try {
    const now = new Date();
    let updatedProfile = real;

    if (real.isLocalAccount) {
      const accountId = real.uid.replace(/^local:/, '');
      const updated = await db
        .update(localAccounts)
        .set({
          displayName,
          nip,
          jabatan,
          pangkatGolongan,
          noHp,
          updatedAt: now,
        })
        .where(eq(localAccounts.id, accountId))
        .returning({
          id: localAccounts.id,
          username: localAccounts.username,
          displayName: localAccounts.displayName,
          role: localAccounts.role,
          kodeOpd: localAccounts.kodeOpd,
          namaOpd: localAccounts.namaOpd,
          nip: localAccounts.nip,
          jabatan: localAccounts.jabatan,
          pangkatGolongan: localAccounts.pangkatGolongan,
          noHp: localAccounts.noHp,
          createdAt: localAccounts.createdAt,
          updatedAt: localAccounts.updatedAt,
        });

      if (!updated.length) {
        res.status(404).json({ error: 'Akun sementara tidak ditemukan.' });
        return;
      }
      const acc = updated[0];
      const role = acc.role === 'perbend' || acc.role === 'kasda' || acc.role === 'opd' ? acc.role : 'pending';
      updatedProfile = {
        uid: `local:${acc.id}`,
        email: `${acc.username}@lokal`,
        displayName: acc.displayName,
        role,
        kodeOpd: role === 'opd' ? acc.kodeOpd : '',
        namaOpd: role === 'opd' ? acc.namaOpd : '',
        nip: acc.nip || '',
        jabatan: acc.jabatan || '',
        pangkatGolongan: acc.pangkatGolongan || '',
        noHp: acc.noHp || '',
        isLocalAccount: true,
        isSimulating: false,
        realRole: role,
        createdAt: acc.createdAt,
        updatedAt: acc.updatedAt,
      };
    } else {
      const updated = await db
        .update(users)
        .set({
          displayName,
          nip,
          jabatan,
          pangkatGolongan,
          noHp,
          updatedAt: now,
        })
        .where(eq(users.uid, real.uid))
        .returning();

      if (!updated.length) {
        res.status(404).json({ error: 'Profil pengguna tidak ditemukan.' });
        return;
      }
      const row = updated[0];
      updatedProfile = {
        ...(row as typeof real),
        nip: row.nip || '',
        jabatan: row.jabatan || '',
        pangkatGolongan: row.pangkatGolongan || '',
        noHp: row.noHp || '',
        isLocalAccount: false,
        isSimulating: false,
        realRole: row.role as typeof real.role,
      };
    }

    // Preserve simulation overlay in response when real admin is currently simulating
    const responseProfile = req.profile?.isSimulating
      ? {
          ...req.profile,
          nip: updatedProfile.nip,
          jabatan: updatedProfile.jabatan,
          pangkatGolongan: updatedProfile.pangkatGolongan,
          noHp: updatedProfile.noHp,
          displayName: req.profile.role === 'opd'
            ? req.profile.displayName
            : `[Simulasi ${req.profile.role === 'perbend' ? 'Perbendaharaan' : 'Kas Daerah'}] ${updatedProfile.displayName}`,
        }
      : updatedProfile;

    res.json({ profile: responseProfile });
  } catch (error) {
    sendDbError(res, 'PATCH /api/me/profile failed', error);
  }
});

// Full workspace loader (OPD strictly isolated)
app.get('/api/workspace', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!requireActive(req, res)) return;
  const p = req.profile!;
  const isOpdUser = p.role === 'opd';
  const isRealAdmin = req.realProfile?.role === 'admin' && !req.realProfile?.isLocalAccount;
  try {
    const [opds, sources, dpa, rl, ba, logs, userRows, allOpdRows, profileLites] = await Promise.all([
      isOpdUser
        ? db.select().from(opdList).where(eq(opdList.kodeOpd, p.kodeOpd)).orderBy(asc(opdList.kodeOpd))
        : db.select().from(opdList).orderBy(asc(opdList.kodeOpd)),
      db.select().from(masterSumberDana).orderBy(asc(masterSumberDana.namaSumber)),
      isOpdUser
        ? db.select().from(dpaItems).where(eq(dpaItems.kodeOpd, p.kodeOpd))
        : db.select().from(dpaItems),
      isOpdUser
        ? db
            .select()
            .from(realisasi)
            .where(eq(realisasi.kodeOpd, p.kodeOpd))
            .orderBy(asc(realisasi.tahun), asc(realisasi.bulanIndex), asc(realisasi.kodeOpd), asc(realisasi.noSp2d))
        : db
            .select()
            .from(realisasi)
            .orderBy(asc(realisasi.tahun), asc(realisasi.bulanIndex), asc(realisasi.kodeOpd), asc(realisasi.noSp2d)),
      isOpdUser
        ? db.select().from(baRekon).where(eq(baRekon.kodeOpd, p.kodeOpd)).orderBy(desc(baRekon.createdAt))
        : db.select().from(baRekon).orderBy(desc(baRekon.createdAt)),
      isOpdUser
        ? db
            .select()
            .from(riwayat)
            .where(eq(riwayat.kodeOpd, p.kodeOpd))
            .orderBy(desc(riwayat.createdAt))
            .limit(500)
        : db.select().from(riwayat).orderBy(desc(riwayat.createdAt)).limit(500),
      p.role === 'admin' ? db.select().from(users).orderBy(asc(users.email)) : Promise.resolve([]),
      isRealAdmin ? db.select().from(opdList).orderBy(asc(opdList.kodeOpd)) : Promise.resolve([]),
      loadAllProfileLites(db),
    ]);

    const enrichedBaList = ba.map((b) => {
      const liveSigners = buildBaSignersFromProfiles(profileLites, {
        kodeOpd: b.kodeOpd,
        namaOpd: b.namaOpd,
        manualOpd: b.signers?.opd?.nama || b.penandatanganOpd,
        manualPerbend: b.signers?.perbend?.nama || b.penandatanganPerbend,
        manualKasda: b.signers?.kasda?.nama || b.penandatanganKasda,
      });
      // Always pull latest jabatan, pangkat, NIP, and unitKerja from live profiles if available
      const pOpd = pickBestRoleProfile(profileLites, 'opd', '', b.kodeOpd);
      const pPrb = pickBestRoleProfile(profileLites, 'perbend', '', '');
      const pKsd = pickBestRoleProfile(profileLites, 'kasda', '', '');
      const mergedSigners: BaSigners = {
        opd: {
          ...liveSigners.opd,
          nama: toBaSignerInfo(pOpd, 'opd', b.kodeOpd, b.namaOpd).nama || liveSigners.opd.nama,
          nip: pOpd?.nip || b.signers?.opd?.nip || '',
          jabatan: pOpd?.jabatan || b.signers?.opd?.jabatan || liveSigners.opd.jabatan,
          pangkatGolongan: pOpd?.pangkatGolongan || b.signers?.opd?.pangkatGolongan || '',
        },
        perbend: {
          ...liveSigners.perbend,
          nama: toBaSignerInfo(pPrb, 'perbend', '', '').nama || liveSigners.perbend.nama,
          nip: pPrb?.nip || b.signers?.perbend?.nip || '',
          jabatan: pPrb?.jabatan || b.signers?.perbend?.jabatan || liveSigners.perbend.jabatan,
          pangkatGolongan: pPrb?.pangkatGolongan || b.signers?.perbend?.pangkatGolongan || '',
        },
        kasda: {
          ...liveSigners.kasda,
          nama: toBaSignerInfo(pKsd, 'kasda', '', '').nama || liveSigners.kasda.nama,
          nip: pKsd?.nip || b.signers?.kasda?.nip || '',
          jabatan: pKsd?.jabatan || b.signers?.kasda?.jabatan || liveSigners.kasda.jabatan,
          pangkatGolongan: pKsd?.pangkatGolongan || b.signers?.kasda?.pangkatGolongan || '',
        },
      };
      return {
        ...b,
        penandatanganOpd: formatSignerSummary(mergedSigners.opd) || b.penandatanganOpd,
        penandatanganPerbend: formatSignerSummary(mergedSigners.perbend) || b.penandatanganPerbend,
        penandatanganKasda: formatSignerSummary(mergedSigners.kasda) || b.penandatanganKasda,
        signers: mergedSigners,
      };
    });

    res.json({
      opdList: opds,
      allOpdOptions: allOpdRows,
      masterSources: sources,
      dpaItems: dpa,
      realisasi: rl,
      baList: enrichedBaList,
      riwayat: logs,
      users: userRows,
    });
  } catch (error) {
    sendDbError(res, 'GET /api/workspace failed', error);
  }
});

// Users management (Admin only)
app.get('/api/users', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!requireAdmin(req, res)) return;
  try {
    const rows = await db.select().from(users).orderBy(asc(users.email));
    res.json({ users: rows });
  } catch (error) {
    sendDbError(res, 'GET /api/users failed', error);
  }
});

app.patch('/api/users/:uid', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!requireAdmin(req, res)) return;
  const targetUid = String(req.params['uid'] || '').trim();
  const { role, kodeOpd, namaOpd, displayName } = req.body as {
    role?: string;
    kodeOpd?: string;
    namaOpd?: string;
    displayName?: string;
  };
  const validRoles = ['pending', 'admin', 'opd', 'perbend', 'kasda'];
  if (!targetUid || !role || !validRoles.includes(role)) {
    res.status(400).json({ error: 'Parameter pengguna atau peran tidak valid.' });
    return;
  }
  try {
    const updated = await db
      .update(users)
      .set({
        role,
        kodeOpd: role === 'opd' ? clampStr(kodeOpd, LIMITS.kodeOpd) : '',
        namaOpd: role === 'opd' ? clampStr(namaOpd, LIMITS.namaOpd) : '',
        displayName: clampStr(displayName || 'Pengguna', LIMITS.displayName),
        updatedAt: new Date(),
      })
      .where(eq(users.uid, targetUid))
      .returning();
    if (!updated.length) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }
    res.json({ user: updated[0] });
  } catch (error) {
    sendDbError(res, 'PATCH /api/users/:uid failed', error);
  }
});

// Temporary Local Accounts Management (Real Google Admin only; never exposes passwordHash)
app.get('/api/admin/local-accounts', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!requireRealAdmin(req, res)) return;
  try {
    const rows = await db
      .select({
        id: localAccounts.id,
        username: localAccounts.username,
        displayName: localAccounts.displayName,
        role: localAccounts.role,
        kodeOpd: localAccounts.kodeOpd,
        namaOpd: localAccounts.namaOpd,
        isActive: localAccounts.isActive,
        createdAt: localAccounts.createdAt,
        updatedAt: localAccounts.updatedAt,
      })
      .from(localAccounts)
      .orderBy(asc(localAccounts.role), asc(localAccounts.username));
    res.json({ accounts: rows });
  } catch (error) {
    sendDbError(res, 'GET /api/admin/local-accounts failed', error);
  }
});

app.post('/api/admin/local-accounts', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!requireRealAdmin(req, res)) return;
  const actor = req.realProfile!;
  const body = req.body as {
    username?: string;
    password?: string;
    displayName?: string;
    role?: string;
    kodeOpd?: string;
  };
  const username = normalizeUsername(body.username || '');
  const password = String(body.password || '');
  const role = String(body.role || '').trim();
  const kodeOpd = String(body.kodeOpd || '').trim();

  if (!isValidUsername(username)) {
    res.status(400).json({ error: 'Nama pengguna harus 3–40 karakter (huruf kecil, angka, titik, tanda hubung, atau garis bawah).' });
    return;
  }
  if (password.length < 6 || password.length > 128) {
    res.status(400).json({ error: 'Kata sandi minimal 6 karakter.' });
    return;
  }
  if (role !== 'perbend' && role !== 'kasda' && role !== 'opd') {
    res.status(400).json({ error: 'Akun sementara hanya boleh untuk peran Perbendaharaan, Kas Daerah, atau Perangkat Daerah.' });
    return;
  }

  try {
    let resolvedKode = '';
    let resolvedNama = '';
    if (role === 'opd') {
      if (!kodeOpd) {
        res.status(400).json({ error: 'Pilih Perangkat Daerah untuk akun sementara peran Perangkat Daerah.' });
        return;
      }
      const foundOpd = await db.select().from(opdList).where(eq(opdList.kodeOpd, kodeOpd)).limit(1);
      if (!foundOpd.length) {
        res.status(400).json({ error: 'Perangkat Daerah tidak ditemukan di daftar master Perangkat Daerah.' });
        return;
      }
      resolvedKode = foundOpd[0].kodeOpd;
      resolvedNama = foundOpd[0].namaOpd;
    }

    const defaultName =
      role === 'perbend'
        ? 'Perbendaharaan (Sementara)'
        : role === 'kasda'
          ? 'Kas Daerah (Sementara)'
          : resolvedNama || 'Perangkat Daerah (Sementara)';
    const displayName = clampStr(body.displayName || defaultName, LIMITS.displayName);
    const id = sanitizeDocId(`la_${hashKey(username)}`, LIMITS.docId);
    const passwordHash = hashPassword(password);

    const saved = await db
      .insert(localAccounts)
      .values({
        id,
        username,
        passwordHash,
        displayName,
        role,
        kodeOpd: resolvedKode,
        namaOpd: resolvedNama,
        isActive: true,
        createdBy: actor.uid,
      })
      .onConflictDoUpdate({
        target: localAccounts.username,
        set: {
          passwordHash,
          displayName,
          role,
          kodeOpd: resolvedKode,
          namaOpd: resolvedNama,
          isActive: true,
          updatedAt: new Date(),
        },
      })
      .returning({
        id: localAccounts.id,
        username: localAccounts.username,
        displayName: localAccounts.displayName,
        role: localAccounts.role,
        kodeOpd: localAccounts.kodeOpd,
        namaOpd: localAccounts.namaOpd,
        isActive: localAccounts.isActive,
        createdAt: localAccounts.createdAt,
        updatedAt: localAccounts.updatedAt,
      });

    // Clear any existing sessions for this account if updated
    await db.delete(localSessions).where(eq(localSessions.accountId, saved[0].id));
    res.json({ account: saved[0] });
  } catch (error) {
    sendDbError(res, 'POST /api/admin/local-accounts failed', error);
  }
});

app.post('/api/admin/local-accounts/generate-all', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!requireRealAdmin(req, res)) return;
  const actor = req.realProfile!;
  const body = req.body as { password?: string };
  const password = String(body.password || '');

  if (password.length < 6 || password.length > 128) {
    res.status(400).json({ error: 'Kata sandi minimal 6 karakter.' });
    return;
  }

  try {
    const opds = await db.select().from(opdList).orderBy(asc(opdList.kodeOpd));
    const passwordHash = hashPassword(password);

    const targets: Array<{
      id: string;
      username: string;
      passwordHash: string;
      displayName: string;
      role: 'perbend' | 'kasda' | 'opd';
      kodeOpd: string;
      namaOpd: string;
      isActive: boolean;
      createdBy: string;
    }> = [
      {
        id: sanitizeDocId(`la_${hashKey('perbend')}`, LIMITS.docId),
        username: 'perbend',
        passwordHash,
        displayName: 'Perbendaharaan (Sementara)',
        role: 'perbend',
        kodeOpd: '',
        namaOpd: '',
        isActive: true,
        createdBy: actor.uid,
      },
      {
        id: sanitizeDocId(`la_${hashKey('kasda')}`, LIMITS.docId),
        username: 'kasda',
        passwordHash,
        displayName: 'Kas Daerah (Sementara)',
        role: 'kasda',
        kodeOpd: '',
        namaOpd: '',
        isActive: true,
        createdBy: actor.uid,
      },
    ];

    const usedUsernames = new Set<string>(['perbend', 'kasda']);
    for (const o of opds) {
      let uname = makeOpdUsername(o.kodeOpd);
      if (usedUsernames.has(uname)) {
        uname = `${uname.slice(0, 32)}_${hashKey(o.kodeOpd).slice(0, 6)}`;
      }
      usedUsernames.add(uname);
      targets.push({
        id: sanitizeDocId(`la_${hashKey(uname)}`, LIMITS.docId),
        username: uname,
        passwordHash,
        displayName: clampStr(`${o.namaOpd} (Sementara)`, LIMITS.displayName),
        role: 'opd',
        kodeOpd: o.kodeOpd,
        namaOpd: o.namaOpd,
        isActive: true,
        createdBy: actor.uid,
      });
    }

    await db.transaction(async (tx) => {
      for (const item of targets) {
        await tx
          .insert(localAccounts)
          .values(item)
          .onConflictDoUpdate({
            target: localAccounts.username,
            set: {
              passwordHash: item.passwordHash,
              displayName: item.displayName,
              role: item.role,
              kodeOpd: item.kodeOpd,
              namaOpd: item.namaOpd,
              isActive: true,
              updatedAt: new Date(),
            },
          });
      }
      await tx.delete(localSessions).where(inArray(localSessions.accountId, targets.map((t) => t.id)));
    });

    const accounts = await db
      .select({
        id: localAccounts.id,
        username: localAccounts.username,
        displayName: localAccounts.displayName,
        role: localAccounts.role,
        kodeOpd: localAccounts.kodeOpd,
        namaOpd: localAccounts.namaOpd,
        isActive: localAccounts.isActive,
        createdAt: localAccounts.createdAt,
        updatedAt: localAccounts.updatedAt,
      })
      .from(localAccounts)
      .orderBy(asc(localAccounts.role), asc(localAccounts.username));

    res.json({ createdCount: targets.length, opdCount: opds.length, accounts });
  } catch (error) {
    sendDbError(res, 'POST /api/admin/local-accounts/generate-all failed', error);
  }
});

app.patch('/api/admin/local-accounts/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!requireRealAdmin(req, res)) return;
  const accountId = String(req.params['id'] || '').trim();
  const body = req.body as { isActive?: boolean; password?: string };

  if (!accountId) {
    res.status(400).json({ error: 'ID akun tidak valid.' });
    return;
  }

  try {
    const patch: Partial<typeof localAccounts.$inferInsert> = { updatedAt: new Date() };
    let revokeSessions = false;

    if (typeof body.isActive === 'boolean') {
      patch.isActive = body.isActive;
      if (!body.isActive) revokeSessions = true;
    }
    if (typeof body.password === 'string' && body.password.length > 0) {
      if (body.password.length < 6 || body.password.length > 128) {
        res.status(400).json({ error: 'Kata sandi baru minimal 6 karakter.' });
        return;
      }
      patch.passwordHash = hashPassword(body.password);
      revokeSessions = true;
    }

    const updated = await db
      .update(localAccounts)
      .set(patch)
      .where(eq(localAccounts.id, accountId))
      .returning({
        id: localAccounts.id,
        username: localAccounts.username,
        displayName: localAccounts.displayName,
        role: localAccounts.role,
        kodeOpd: localAccounts.kodeOpd,
        namaOpd: localAccounts.namaOpd,
        isActive: localAccounts.isActive,
        createdAt: localAccounts.createdAt,
        updatedAt: localAccounts.updatedAt,
      });

    if (!updated.length) {
      res.status(404).json({ error: 'Akun sementara tidak ditemukan.' });
      return;
    }
    if (revokeSessions) {
      await db.delete(localSessions).where(eq(localSessions.accountId, accountId));
    }
    res.json({ account: updated[0] });
  } catch (error) {
    sendDbError(res, 'PATCH /api/admin/local-accounts/:id failed', error);
  }
});

app.delete('/api/admin/local-accounts/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!requireRealAdmin(req, res)) return;
  const accountId = String(req.params['id'] || '').trim();
  if (!accountId) {
    res.status(400).json({ error: 'ID akun tidak valid.' });
    return;
  }
  try {
    await db.delete(localAccounts).where(eq(localAccounts.id, accountId));
    res.json({ ok: true });
  } catch (error) {
    sendDbError(res, 'DELETE /api/admin/local-accounts/:id failed', error);
  }
});

// Bulk Import DPA (Admin only, anti-duplicate via PostgreSQL ON CONFLICT)
app.post('/api/import/dpa', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!requireAdmin(req, res)) return;
  const actor = req.profile!;
  const body = req.body as {
    rows?: Array<{
      id: string;
      kodeOpd: string;
      namaOpd: string;
      kodeSubKeg: string;
      namaSubKeg: string;
      kodeAkun: string;
      namaAkun: string;
      sumberDana: string;
      pagu: number;
      tahun: number;
    }>;
    opds?: Array<{ id: string; kodeOpd: string; namaOpd: string }>;
    sources?: Array<{ id: string; namaSumber: string; tahun: number }>;
  };

  const rawRows = Array.isArray(body.rows) ? body.rows : [];
  const rawOpds = Array.isArray(body.opds) ? body.opds : [];
  const rawSources = Array.isArray(body.sources) ? body.sources : [];

  if (!rawRows.length) {
    res.status(400).json({ error: 'Tidak ada baris DPA untuk diimpor.' });
    return;
  }

  try {
    const uniqueOpds = Array.from(
      new Map(
        rawOpds
          .filter((o) => o && o.kodeOpd && !isSummaryLabel(o.kodeOpd) && !isSummaryLabel(o.namaOpd))
          .map((o) => [
            normCode(o.kodeOpd),
            {
              id: sanitizeDocId(o.id, LIMITS.docId),
              kodeOpd: clampStr(o.kodeOpd, LIMITS.kodeOpd) || 'UMUM',
              namaOpd: clampStr(o.namaOpd || o.kodeOpd, LIMITS.namaOpd) || 'UMUM',
            },
          ]),
      ).values(),
    );

    const uniqueSources = Array.from(
      new Map(
        rawSources
          .filter((s) => s && s.namaSumber && !isSummaryLabel(s.namaSumber) && s.tahun >= 2000 && s.tahun <= 2100)
          .map((s) => [
            `${s.tahun}|${clampStr(s.namaSumber, LIMITS.sumberDana)}`,
            {
              id: sanitizeDocId(s.id, LIMITS.docId),
              namaSumber: clampStr(s.namaSumber, LIMITS.sumberDana),
              tahun: Math.trunc(s.tahun),
            },
          ]),
      ).values(),
    );

    const uniqueRows = Array.from(
      new Map(
        rawRows
          .filter(
            (r) =>
              r &&
              r.id &&
              r.sumberDana &&
              !isSummaryLabel(r.kodeOpd) &&
              !isSummaryLabel(r.namaOpd) &&
              !isSummaryLabel(r.sumberDana) &&
              !isSummaryLabel(r.kodeAkun) &&
              r.tahun >= 2000 &&
              r.tahun <= 2100,
          )
          .map((r) => [
            sanitizeDocId(r.id, LIMITS.docId),
            {
              id: sanitizeDocId(r.id, LIMITS.docId),
              kodeOpd: clampStr(r.kodeOpd, LIMITS.kodeOpd),
              namaOpd: clampStr(r.namaOpd, LIMITS.namaOpd),
              kodeSubKeg: clampStr(r.kodeSubKeg, LIMITS.kodeSubKeg),
              namaSubKeg: clampStr(r.namaSubKeg, LIMITS.namaSubKeg),
              kodeAkun: clampStr(r.kodeAkun, LIMITS.kodeAkun),
              namaAkun: clampStr(r.namaAkun, LIMITS.namaAkun),
              sumberDana: clampStr(r.sumberDana, LIMITS.sumberDana),
              pagu: Number.isFinite(Number(r.pagu)) ? Number(r.pagu) : 0,
              tahun: Math.trunc(r.tahun),
            },
          ]),
      ).values(),
    );

    const result = await db.transaction(async (tx) => {
      // Count existing DPA ids accurately in SQL
      const ids = uniqueRows.map((r) => r.id);
      const existingSet = new Set<string>();
      for (const chunk of chunkArray(ids, 1000)) {
        const found = await tx
          .select({ id: dpaItems.id })
          .from(dpaItems)
          .where(inArray(dpaItems.id, chunk));
        for (const f of found) existingSet.add(f.id);
      }

      for (const chunk of chunkArray(uniqueOpds, 400)) {
        await tx
          .insert(opdList)
          .values(chunk)
          .onConflictDoUpdate({
            target: opdList.kodeOpd,
            set: {
              namaOpd: sql`excluded.nama_opd`,
              updatedAt: new Date(),
            },
          });
      }

      for (const chunk of chunkArray(uniqueSources, 400)) {
        await tx
          .insert(masterSumberDana)
          .values(chunk)
          .onConflictDoNothing();
      }

      for (const chunk of chunkArray(uniqueRows, 400)) {
        await tx
          .insert(dpaItems)
          .values(chunk)
          .onConflictDoUpdate({
            target: dpaItems.id,
            set: {
              kodeOpd: sql`excluded.kode_opd`,
              namaOpd: sql`excluded.nama_opd`,
              kodeSubKeg: sql`excluded.kode_sub_keg`,
              namaSubKeg: sql`excluded.nama_sub_keg`,
              kodeAkun: sql`excluded.kode_akun`,
              namaAkun: sql`excluded.nama_akun`,
              sumberDana: sql`excluded.sumber_dana`,
              pagu: sql`excluded.pagu`,
              tahun: sql`excluded.tahun`,
              updatedAt: new Date(),
            },
          });
      }

      const dpaUpdated = uniqueRows.filter((r) => existingSet.has(r.id)).length;
      const dpaNew = uniqueRows.length - dpaUpdated;

      await tx.insert(riwayat).values({
        id: makeLogId('imp_dpa'),
        realisasiId: '',
        noSp2d: '',
        kodeOpd: '',
        aksi: 'IMPOR_DATA',
        levelPengisian: 'SISTEM',
        nilaiLama: '',
        nilaiBaru: `${uniqueRows.length} baris DPA`,
        catatan: clampStr(
          `Impor DPA (${dpaNew} baru, ${dpaUpdated} diperbarui) & ${uniqueSources.length} sumber dana`,
          LIMITS.catatan,
        ),
        actorUid: actor.uid,
        actorName: clampStr(actor.displayName || actor.email || 'Admin', LIMITS.displayName),
        actorRole: actor.role,
      });

      return {
        dpaCount: uniqueRows.length,
        dpaNew,
        dpaUpdated,
        opdCount: uniqueOpds.length,
        sourceCount: uniqueSources.length,
      };
    });

    res.json(result);
  } catch (error) {
    sendDbError(res, 'POST /api/import/dpa failed', error);
  }
});

// Bulk Import Realisasi (Admin only, server-side DPA comparison + anti-duplicate)
app.post('/api/import/realisasi', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!requireAdmin(req, res)) return;
  const actor = req.profile!;
  const body = req.body as {
    rows?: Array<{
      id: string;
      noSp2d: string;
      tanggalSp2d: string;
      tanggalTransfer?: string;
      noSpm?: string;
      tanggalSpm?: string;
      bulan: string;
      bulanIndex: number;
      tahun: number;
      kodeOpd: string;
      namaOpd: string;
      kodeSubKeg: string;
      namaSubKeg: string;
      kodeAkun: string;
      namaAkun: string;
      uraian: string;
      nilaiRealisasi: number;
    }>;
    opds?: Array<{ id: string; kodeOpd: string; namaOpd: string }>;
    skipExisting?: boolean;
  };

  const rawRows = Array.isArray(body.rows) ? body.rows : [];
  const rawOpds = Array.isArray(body.opds) ? body.opds : [];
  const skipExisting = body.skipExisting !== false;

  if (!rawRows.length) {
    res.status(400).json({ error: 'Tidak ada baris realisasi untuk diimpor.' });
    return;
  }

  try {
    const allDpa = await db.select().from(dpaItems);
    const byCode = new Map<string, Set<string>>();
    const byName = new Map<string, Set<string>>();
    const add = (m: Map<string, Set<string>>, k: string, v: string) => {
      if (!v) return;
      let set = m.get(k);
      if (!set) {
        set = new Set();
        m.set(k, set);
      }
      set.add(v);
    };
    for (const d of allDpa) {
      if (d.kodeOpd && d.kodeSubKeg && d.kodeAkun) {
        add(byCode, `${normCode(d.kodeOpd)}|${normCode(d.kodeSubKeg)}|${normCode(d.kodeAkun)}`, d.sumberDana);
      }
      if (d.namaOpd && d.namaSubKeg && d.namaAkun) {
        add(byName, `${normName(d.namaOpd)}|${normName(d.namaSubKeg)}|${normName(d.namaAkun)}`, d.sumberDana);
      }
    }

    const uniqueOpds = Array.from(
      new Map(
        rawOpds
          .filter((o) => o && o.kodeOpd && !isSummaryLabel(o.kodeOpd) && !isSummaryLabel(o.namaOpd))
          .map((o) => [
            normCode(o.kodeOpd),
            {
              id: sanitizeDocId(o.id, LIMITS.docId),
              kodeOpd: clampStr(o.kodeOpd, LIMITS.kodeOpd) || 'UMUM',
              namaOpd: clampStr(o.namaOpd || o.kodeOpd, LIMITS.namaOpd) || 'UMUM',
            },
          ]),
      ).values(),
    );

    const uniqueRows = Array.from(
      new Map(
        rawRows
          .filter(
            (r) =>
              r &&
              r.id &&
              r.noSp2d &&
              r.kodeOpd &&
              !isSummaryLabel(r.noSp2d) &&
              !isSummaryLabel(r.kodeOpd) &&
              !isSummaryLabel(r.namaOpd) &&
              !isSummaryLabel(r.kodeAkun) &&
              Number.isFinite(Number(r.tahun)) &&
              Number(r.tahun) >= 2000 &&
              Number(r.tahun) <= 2100,
          )
          .map((r) => {
            const id = sanitizeDocId(r.id, LIMITS.docId);
            const kodeOpd = clampStr(r.kodeOpd, LIMITS.kodeOpd);
            const namaOpd = clampStr(r.namaOpd, LIMITS.namaOpd);
            const kodeSubKeg = clampStr(r.kodeSubKeg, LIMITS.kodeSubKeg);
            const namaSubKeg = clampStr(r.namaSubKeg, LIMITS.namaSubKeg);
            const kodeAkun = clampStr(r.kodeAkun, LIMITS.kodeAkun);
            const namaAkun = clampStr(r.namaAkun, LIMITS.namaAkun);

            let matched = byCode.get(`${normCode(kodeOpd)}|${normCode(kodeSubKeg)}|${normCode(kodeAkun)}`);
            if (!matched) {
              matched = byName.get(`${normName(namaOpd)}|${normName(namaSubKeg)}|${normName(namaAkun)}`);
            }
            const dpaSources = matched
              ? Array.from(matched).slice(0, 10).map((s) => clampStr(s, LIMITS.sumberDana))
              : [];
            const dpaSumberDana = clampStr(dpaSources.join('; '), LIMITS.dpaSumberDana);

            return [
              id,
              {
                id,
                noSp2d: clampStr(r.noSp2d, LIMITS.noSp2d),
                tanggalSp2d: clampStr(r.tanggalSp2d, LIMITS.tanggalSp2d),
                tanggalTransfer: clampStr(r.tanggalTransfer, LIMITS.tanggalTransfer),
                noSpm: clampStr(r.noSpm, LIMITS.noSpm),
                tanggalSpm: clampStr(r.tanggalSpm, LIMITS.tanggalSpm),
                bulan: clampStr(r.bulan, 30),
                bulanIndex: Math.min(12, Math.max(1, Math.trunc(r.bulanIndex))),
                tahun: Math.trunc(r.tahun),
                kodeOpd,
                namaOpd,
                kodeSubKeg,
                namaSubKeg,
                kodeAkun,
                namaAkun,
                uraian: clampStr(r.uraian, LIMITS.uraian),
                nilaiRealisasi: Number.isFinite(Number(r.nilaiRealisasi)) ? Number(r.nilaiRealisasi) : 0,
                dpaSumberDana,
                dpaSources,
              },
            ];
          }),
      ).values(),
    );

    const result = await db.transaction(async (tx) => {
      for (const chunk of chunkArray(uniqueOpds, 400)) {
        await tx
          .insert(opdList)
          .values(chunk)
          .onConflictDoUpdate({
            target: opdList.kodeOpd,
            set: {
              namaOpd: sql`excluded.nama_opd`,
              updatedAt: new Date(),
            },
          });
      }

      const ids = uniqueRows.map((r) => r.id);
      const existingSet = new Set<string>();
      for (const chunk of chunkArray(ids, 1000)) {
        const found = await tx
          .select({ id: realisasi.id })
          .from(realisasi)
          .where(inArray(realisasi.id, chunk));
        for (const f of found) existingSet.add(f.id);
      }

      let inserted = 0;
      let updated = 0;
      let skipped = 0;

      if (skipExisting) {
        const toInsert = uniqueRows.filter((r) => !existingSet.has(r.id));
        skipped = uniqueRows.length - toInsert.length;
        for (const chunk of chunkArray(toInsert, 400)) {
          await tx
            .insert(realisasi)
            .values(chunk)
            .onConflictDoNothing({ target: realisasi.id });
        }
        inserted = toInsert.length;
      } else {
        for (const chunk of chunkArray(uniqueRows, 400)) {
          // Only updates descriptive & DPA comparison columns; NEVER touches role submissions or rekon outcome
          await tx
            .insert(realisasi)
            .values(chunk)
            .onConflictDoUpdate({
              target: realisasi.id,
              set: {
                tanggalSp2d: sql`excluded.tanggal_sp2d`,
                tanggalTransfer: sql`excluded.tanggal_transfer`,
                noSpm: sql`excluded.no_spm`,
                tanggalSpm: sql`excluded.tanggal_spm`,
                bulan: sql`excluded.bulan`,
                bulanIndex: sql`excluded.bulan_index`,
                tahun: sql`excluded.tahun`,
                namaOpd: sql`excluded.nama_opd`,
                kodeSubKeg: sql`excluded.kode_sub_keg`,
                namaSubKeg: sql`excluded.nama_sub_keg`,
                kodeAkun: sql`excluded.kode_akun`,
                namaAkun: sql`excluded.nama_akun`,
                uraian: sql`excluded.uraian`,
                nilaiRealisasi: sql`excluded.nilai_realisasi`,
                dpaSumberDana: sql`excluded.dpa_sumber_dana`,
                dpaSources: sql`excluded.dpa_sources`,
                updatedAt: new Date(),
              },
            });
        }
        updated = existingSet.size;
        inserted = uniqueRows.length - updated;
      }

      const periods = Array.from(new Set(uniqueRows.map((x) => `${x.bulan} ${x.tahun}`))).join(', ');
      await tx.insert(riwayat).values({
        id: makeLogId('imp_rl'),
        realisasiId: '',
        noSp2d: '',
        kodeOpd: '',
        aksi: 'IMPOR_DATA',
        levelPengisian: 'SISTEM',
        nilaiLama: '',
        nilaiBaru: `${inserted} baru, ${updated} perbarui, ${skipped} dilewati`,
        catatan: clampStr(`Impor Realisasi ${periods}`, LIMITS.catatan),
        actorUid: actor.uid,
        actorName: clampStr(actor.displayName || actor.email || 'Admin', LIMITS.displayName),
        actorRole: actor.role,
      });

      return { imported: uniqueRows.length, inserted, updated, skipped };
    });

    res.json(result);
  } catch (error) {
    sendDbError(res, 'POST /api/import/realisasi failed', error);
  }
});

// Role funding source submission (OPD / Perbend / Kasda)
app.post('/api/realisasi/submit-role', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!requireActive(req, res)) return;
  const actor = req.profile!;
  if (actor.role !== 'opd' && actor.role !== 'perbend' && actor.role !== 'kasda') {
    res.status(403).json({ error: 'Administrator Sistem tidak mengisi kolom versi Perangkat Daerah, Perbendaharaan, atau Kas Daerah secara langsung.' });
    return;
  }

  const { ids, sumberDana, level, catatan } = req.body as {
    ids?: string[];
    sumberDana?: string;
    level?: string;
    catatan?: string;
  };
  const cleanIds = Array.isArray(ids) ? Array.from(new Set(ids.filter(Boolean))) : [];
  const cleanVal = clampStr(sumberDana, LIMITS.sumberDana);
  const validLevels = ['SP2D', 'SUB_KEGIATAN', 'REKENING', 'SISTEM'];
  const cleanLevel = level && validLevels.includes(level) ? level : 'REKENING';

  if (!cleanIds.length) {
    res.status(400).json({ error: 'Pilih minimal satu baris SP2D.' });
    return;
  }
  if (!cleanVal) {
    res.status(400).json({ error: 'Sumber dana wajib dipilih dari data DPA.' });
    return;
  }

  const aksi = actor.role === 'opd' ? 'ISI_OPD' : actor.role === 'perbend' ? 'ISI_PERBEND' : 'ISI_KASDA';

  try {
    const result = await db.transaction(async (tx) => {
      const targetRows = await tx
        .select()
        .from(realisasi)
        .where(
          actor.role === 'opd'
            ? and(inArray(realisasi.id, cleanIds), eq(realisasi.kodeOpd, actor.kodeOpd))
            : inArray(realisasi.id, cleanIds),
        );

      let updated = 0;
      let skippedLocked = 0;
      let autoFinalCount = 0;
      const logValues: Array<typeof riwayat.$inferInsert> = [];
      const touchedScopes: Array<{ tahun: number; bulanIndex: number; bulan: string; kodeOpd: string; namaOpd: string }> = [];

      for (const r of targetRows) {
        if (r.isLocked || r.statusRekon === 'FINAL_REKON') {
          skippedLocked++;
          continue;
        }
        const nextOpd = actor.role === 'opd' ? cleanVal : r.sumberDanaOpd;
        const nextPerbend = actor.role === 'perbend' ? cleanVal : r.sumberDanaPerbend;
        const nextKasda = actor.role === 'kasda' ? cleanVal : r.sumberDanaKasda;
        const oldVal =
          actor.role === 'opd'
            ? r.sumberDanaOpd
            : actor.role === 'perbend'
              ? r.sumberDanaPerbend
              : r.sumberDanaKasda;

        const { statusRekon, sumberDanaFinal } = computeRekonOutcome(nextOpd, nextPerbend, nextKasda);
        if (statusRekon === 'FINAL_OTOMATIS') {
          autoFinalCount++;
          touchedScopes.push({
            tahun: r.tahun,
            bulanIndex: r.bulanIndex,
            bulan: r.bulan,
            kodeOpd: r.kodeOpd,
            namaOpd: r.namaOpd,
          });
        }

        // Reset any stale 3-party proposal whenever an original role submission changes
        const patch: Partial<typeof realisasi.$inferInsert> = {
          statusRekon,
          sumberDanaFinal,
          usulanSumberDana: '',
          usulanOlehRole: '',
          usulanOlehName: '',
          usulanCatatan: '',
          persetujuanRoles: [],
          updatedAt: new Date(),
        };
        if (actor.role === 'opd') {
          patch.sumberDanaOpd = cleanVal;
          patch.opdUpdatedBy = actor.uid;
        } else if (actor.role === 'perbend') {
          patch.sumberDanaPerbend = cleanVal;
          patch.perbendUpdatedBy = actor.uid;
        } else {
          patch.sumberDanaKasda = cleanVal;
          patch.kasdaUpdatedBy = actor.uid;
        }

        await tx.update(realisasi).set(patch).where(eq(realisasi.id, r.id));
        updated++;

        logValues.push({
          id: makeLogId('isi'),
          realisasiId: r.id,
          noSp2d: r.noSp2d,
          kodeOpd: r.kodeOpd,
          aksi,
          levelPengisian: cleanLevel,
          nilaiLama: clampStr(oldVal, LIMITS.sumberDana),
          nilaiBaru: cleanVal,
          catatan: clampStr(
            catatan ||
              `Pengisian via level ${cleanLevel}${statusRekon === 'FINAL_OTOMATIS' ? ' (Final Otomatis)' : ''}`,
            LIMITS.catatan,
          ),
          actorUid: actor.uid,
          actorName: formatActorLabel(actor),
          actorRole: actor.role,
        });
      }

      if (logValues.length) {
        for (const chunk of chunkArray(logValues, 300)) {
          await tx.insert(riwayat).values(chunk);
        }
      }

      let autoBaCount = 0;
      if (touchedScopes.length) {
        autoBaCount = await maybeAutoCreateMonthlyBa(tx, touchedScopes);
      }

      return { updated, skippedLocked, autoFinalCount, autoBaCount };
    });

    res.json(result);
  } catch (error) {
    sendDbError(res, 'POST /api/realisasi/submit-role failed', error);
  }
});

// Lock / Unlock SP2D
app.post('/api/realisasi/toggle-lock', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!requireStaff(req, res)) return;
  const actor = req.profile!;
  const { ids, noSp2d, kodeOpd, lock, reason } = req.body as {
    ids?: string[];
    noSp2d?: string;
    kodeOpd?: string;
    lock?: boolean;
    reason?: string;
  };
  const shouldLock = !!lock;
  if (!shouldLock && actor.role !== 'admin') {
    res.status(403).json({ error: 'Hanya Administrator Sistem yang dapat membuka kunci SP2D.' });
    return;
  }
  const cleanIds = Array.isArray(ids) ? ids.filter(Boolean) : [];
  if (!cleanIds.length || !noSp2d || !kodeOpd) {
    res.status(400).json({ error: 'Data SP2D tidak lengkap.' });
    return;
  }

  try {
    const lockId = sanitizeDocId(`lk_${hashKey(noSp2d)}`, LIMITS.docId);
    const cleanReason = clampStr(
      reason || (shouldLock ? 'Dikunci untuk rekonsiliasi' : 'Dibuka oleh Administrator Sistem'),
      LIMITS.lockedReason,
    );

    await db.transaction(async (tx) => {
      await tx
        .insert(sp2dLocks)
        .values({
          id: lockId,
          noSp2d: clampStr(noSp2d, LIMITS.noSp2d),
          kodeOpd: clampStr(kodeOpd, LIMITS.kodeOpd),
          isLocked: shouldLock,
          lockedBy: actor.uid,
          lockedReason: cleanReason,
        })
        .onConflictDoUpdate({
          target: sp2dLocks.noSp2d,
          set: {
            isLocked: shouldLock,
            lockedBy: actor.uid,
            lockedReason: cleanReason,
            updatedAt: new Date(),
          },
        });

      await tx
        .update(realisasi)
        .set({ isLocked: shouldLock, updatedAt: new Date() })
        .where(inArray(realisasi.id, cleanIds));

      await tx.insert(riwayat).values({
        id: makeLogId('lk'),
        realisasiId: cleanIds[0],
        noSp2d: clampStr(noSp2d, LIMITS.noSp2d),
        kodeOpd: clampStr(kodeOpd, LIMITS.kodeOpd),
        aksi: shouldLock ? 'KUNCI_SP2D' : 'BUKA_KUNCI',
        levelPengisian: 'SP2D',
        nilaiLama: shouldLock ? 'TERBUKA' : 'TERKUNCI',
        nilaiBaru: shouldLock ? 'TERKUNCI' : 'TERBUKA',
        catatan: clampStr(cleanReason, LIMITS.catatan),
        actorUid: actor.uid,
        actorName: clampStr(actor.displayName || actor.email, LIMITS.displayName),
        actorRole: actor.role,
      });
    });

    res.json({ ok: true });
  } catch (error) {
    sendDbError(res, 'POST /api/realisasi/toggle-lock failed', error);
  }
});

// Legacy single-role override disabled (Admin hands-off; 3-role consensus required)
app.post('/api/realisasi/reconcile', requireAuth, (_req: AuthRequest, res: Response) => {
  res.status(403).json({
    error: 'Penetapan sepihak dinonaktifkan. Sumber dana final wajib diajukan oleh salah satu pihak dan disetujui oleh dua pihak lainnya (Perangkat Daerah, Perbendaharaan, dan Kas Daerah) tanpa campur tangan Administrator Sistem.',
  });
});

// 3-Party Reconciliation: Step 1 — Any of the 3 roles proposes a final funding source (counts as 1 of 3 approvals)
app.post('/api/realisasi/rekon/propose', requireAuth, async (req: AuthRequest, res: Response) => {
  const role = requireTriRole(req, res);
  if (!role) return;
  const actor = req.profile!;
  const body = req.body as {
    ids?: string[];
    finalSumberDana?: string;
    catatan?: string;
  };
  const cleanIds = Array.isArray(body.ids) ? Array.from(new Set(body.ids.filter(Boolean))) : [];
  const cleanFinal = clampStr(body.finalSumberDana, LIMITS.sumberDana);
  const cleanNote = clampStr(body.catatan, LIMITS.catatan);

  if (!cleanIds.length) {
    res.status(400).json({ error: 'Pilih minimal satu transaksi selisih.' });
    return;
  }
  if (!cleanFinal) {
    res.status(400).json({ error: 'Sumber dana final yang diusulkan wajib dipilih.' });
    return;
  }
  if (!cleanNote) {
    res.status(400).json({ error: 'Alasan / dasar usulan rekonsiliasi wajib diisi.' });
    return;
  }

  try {
    const actorName = formatActorLabel(actor);
    const result = await db.transaction(async (tx) => {
      const targetRows = await tx
        .select()
        .from(realisasi)
        .where(
          role === 'opd'
            ? and(inArray(realisasi.id, cleanIds), eq(realisasi.kodeOpd, actor.kodeOpd))
            : inArray(realisasi.id, cleanIds),
        );

      let proposedCount = 0;
      let skippedCount = 0;
      const logValues: Array<typeof riwayat.$inferInsert> = [];

      for (const r of targetRows) {
        if (r.statusRekon !== 'PERLU_REKON' || r.isLocked) {
          skippedCount++;
          continue;
        }
        const hadOldProposal = !!r.usulanSumberDana;
        await tx
          .update(realisasi)
          .set({
            usulanSumberDana: cleanFinal,
            usulanOlehRole: role,
            usulanOlehName: actorName,
            usulanCatatan: cleanNote,
            persetujuanRoles: [role],
            updatedAt: new Date(),
          })
          .where(eq(realisasi.id, r.id));
        proposedCount++;

        logValues.push({
          id: makeLogId('usl'),
          realisasiId: r.id,
          noSp2d: r.noSp2d,
          kodeOpd: r.kodeOpd,
          aksi: 'USUL_REKON',
          levelPengisian: 'REKENING',
          nilaiLama: clampStr(hadOldProposal ? r.usulanSumberDana : 'Belum ada usulan', LIMITS.sumberDana),
          nilaiBaru: cleanFinal,
          catatan: clampStr(`${cleanNote} (Menunggu persetujuan dua peran lainnya)`, LIMITS.catatan),
          actorUid: actor.uid,
          actorName,
          actorRole: role,
        });
      }

      if (logValues.length) {
        for (const chunk of chunkArray(logValues, 300)) {
          await tx.insert(riwayat).values(chunk);
        }
      }
      return { proposedCount, skippedCount };
    });

    if (!result.proposedCount) {
      res.status(400).json({ error: 'Tidak ada baris Perlu Rekonsiliasi terbuka yang dapat diajukan oleh akun Anda.' });
      return;
    }
    res.json(result);
  } catch (error) {
    sendDbError(res, 'POST /api/realisasi/rekon/propose failed', error);
  }
});

// 3-Party Reconciliation: Step 2 — Other 2 roles approve proposal; 3/3 auto-finalizes & auto-generates monthly SKPD BA Rekon
app.post('/api/realisasi/rekon/approve', requireAuth, async (req: AuthRequest, res: Response) => {
  const role = requireTriRole(req, res);
  if (!role) return;
  const actor = req.profile!;
  const body = req.body as { ids?: string[] };
  const cleanIds = Array.isArray(body.ids) ? Array.from(new Set(body.ids.filter(Boolean))) : [];

  if (!cleanIds.length) {
    res.status(400).json({ error: 'Pilih minimal satu usulan untuk disetujui.' });
    return;
  }

  try {
    const actorName = formatActorLabel(actor);
    const result = await db.transaction(async (tx) => {
      const targetRows = await tx
        .select()
        .from(realisasi)
        .where(
          role === 'opd'
            ? and(inArray(realisasi.id, cleanIds), eq(realisasi.kodeOpd, actor.kodeOpd))
            : inArray(realisasi.id, cleanIds),
        );

      let approvedCount = 0;
      let finalizedCount = 0;
      let skippedCount = 0;
      const logValues: Array<typeof riwayat.$inferInsert> = [];
      const touchedScopes: Array<{ tahun: number; bulanIndex: number; bulan: string; kodeOpd: string; namaOpd: string }> = [];

      for (const r of targetRows) {
        if (r.statusRekon !== 'PERLU_REKON' || r.isLocked || !r.usulanSumberDana) {
          skippedCount++;
          continue;
        }
        const currentApprovals = Array.isArray(r.persetujuanRoles) ? r.persetujuanRoles : [];
        if (currentApprovals.includes(role)) {
          skippedCount++;
          continue;
        }
        const nextApprovals = Array.from(new Set([...currentApprovals, role]));
        const consensusReached = THREE_ROLES.every((tr) => nextApprovals.includes(tr));

        const rolePatch: Partial<typeof realisasi.$inferInsert> = {
          persetujuanRoles: nextApprovals,
          updatedAt: new Date(),
        };
        if (role === 'opd' && !r.opdUpdatedBy) rolePatch.opdUpdatedBy = actor.uid;
        if (role === 'perbend' && !r.perbendUpdatedBy) rolePatch.perbendUpdatedBy = actor.uid;
        if (role === 'kasda' && !r.kasdaUpdatedBy) rolePatch.kasdaUpdatedBy = actor.uid;

        if (consensusReached) {
          rolePatch.statusRekon = 'FINAL_REKON';
          rolePatch.sumberDanaFinal = r.usulanSumberDana;
          rolePatch.catatanRekon = r.usulanCatatan;
          rolePatch.isLocked = true;
          rolePatch.rekonUpdatedBy = 'KONSENSUS_3_ROLE';
          finalizedCount++;
          touchedScopes.push({
            tahun: r.tahun,
            bulanIndex: r.bulanIndex,
            bulan: r.bulan,
            kodeOpd: r.kodeOpd,
            namaOpd: r.namaOpd,
          });
        }

        await tx.update(realisasi).set(rolePatch).where(eq(realisasi.id, r.id));
        approvedCount++;

        logValues.push({
          id: makeLogId('stj'),
          realisasiId: r.id,
          noSp2d: r.noSp2d,
          kodeOpd: r.kodeOpd,
          aksi: consensusReached ? 'KEPUTUSAN_REKON' : 'SETUJU_REKON',
          levelPengisian: 'REKENING',
          nilaiLama: clampStr(
            consensusReached
              ? `Perangkat Daerah:${r.sumberDanaOpd} | Perbendaharaan:${r.sumberDanaPerbend} | Kas Daerah:${r.sumberDanaKasda}`
              : `${currentApprovals.length}/3 setuju`,
            LIMITS.sumberDana,
          ),
          nilaiBaru: consensusReached ? r.usulanSumberDana : `${nextApprovals.length}/3 setuju`,
          catatan: clampStr(
            consensusReached
              ? `Final Konsensus Tiga Pihak (Perangkat Daerah, Perbendaharaan, Kas Daerah): ${r.usulanCatatan}`
              : `Menyetujui usulan "${r.usulanSumberDana}" dari ${r.usulanOlehName || r.usulanOlehRole}`,
            LIMITS.catatan,
          ),
          actorUid: actor.uid,
          actorName,
          actorRole: role,
        });
      }

      if (logValues.length) {
        for (const chunk of chunkArray(logValues, 300)) {
          await tx.insert(riwayat).values(chunk);
        }
      }

      let autoBaCount = 0;
      if (touchedScopes.length) {
        autoBaCount = await maybeAutoCreateMonthlyBa(tx, touchedScopes);
      }

      return { approvedCount, finalizedCount, skippedCount, autoBaCount };
    });

    if (!result.approvedCount) {
      res.status(400).json({ error: 'Tidak ada usulan yang menunggu persetujuan peran Anda.' });
      return;
    }
    res.json(result);
  } catch (error) {
    sendDbError(res, 'POST /api/realisasi/rekon/approve failed', error);
  }
});

// 3-Party Reconciliation: Step 3 — Reject an active proposal with a mandatory reason
app.post('/api/realisasi/rekon/reject', requireAuth, async (req: AuthRequest, res: Response) => {
  const role = requireTriRole(req, res);
  if (!role) return;
  const actor = req.profile!;
  const body = req.body as { ids?: string[]; catatan?: string };
  const cleanIds = Array.isArray(body.ids) ? Array.from(new Set(body.ids.filter(Boolean))) : [];
  const cleanNote = clampStr(body.catatan, LIMITS.catatan);

  if (!cleanIds.length) {
    res.status(400).json({ error: 'Pilih minimal satu usulan yang ditolak.' });
    return;
  }
  if (!cleanNote) {
    res.status(400).json({ error: 'Alasan penolakan usulan wajib diisi.' });
    return;
  }

  try {
    const actorName = formatActorLabel(actor);
    const result = await db.transaction(async (tx) => {
      const targetRows = await tx
        .select()
        .from(realisasi)
        .where(
          role === 'opd'
            ? and(inArray(realisasi.id, cleanIds), eq(realisasi.kodeOpd, actor.kodeOpd))
            : inArray(realisasi.id, cleanIds),
        );

      let rejectedCount = 0;
      const logValues: Array<typeof riwayat.$inferInsert> = [];

      for (const r of targetRows) {
        if (r.statusRekon !== 'PERLU_REKON' || r.isLocked || !r.usulanSumberDana) continue;
        await tx
          .update(realisasi)
          .set({
            usulanSumberDana: '',
            usulanOlehRole: '',
            usulanOlehName: '',
            usulanCatatan: '',
            persetujuanRoles: [],
            updatedAt: new Date(),
          })
          .where(eq(realisasi.id, r.id));
        rejectedCount++;

        logValues.push({
          id: makeLogId('tlk'),
          realisasiId: r.id,
          noSp2d: r.noSp2d,
          kodeOpd: r.kodeOpd,
          aksi: 'TOLAK_REKON',
          levelPengisian: 'REKENING',
          nilaiLama: clampStr(r.usulanSumberDana, LIMITS.sumberDana),
          nilaiBaru: 'DITOLAK / USUL ULANG',
          catatan: cleanNote,
          actorUid: actor.uid,
          actorName,
          actorRole: role,
        });
      }

      if (logValues.length) {
        for (const chunk of chunkArray(logValues, 300)) {
          await tx.insert(riwayat).values(chunk);
        }
      }
      return { rejectedCount };
    });

    if (!result.rejectedCount) {
      res.status(400).json({ error: 'Tidak ada usulan aktif yang dapat ditolak.' });
      return;
    }
    res.json(result);
  } catch (error) {
    sendDbError(res, 'POST /api/realisasi/rekon/reject failed', error);
  }
});

// Auto-generate BA Rekon (Strictly 3 operational roles only; Admin hands-off)
app.post('/api/ba-rekon', requireAuth, async (req: AuthRequest, res: Response) => {
  const role = requireTriRole(req, res);
  if (!role) return;
  const actor = req.profile!;
  const body = req.body as {
    rowIds?: string[];
    bulan?: string;
    tahun?: number;
    kodeOpd?: string;
    namaOpd?: string;
    penandatanganOpd?: string;
    penandatanganPerbend?: string;
    penandatanganKasda?: string;
    penandatanganAdmin?: string;
    catatan?: string;
  };
  const rowIds = Array.isArray(body.rowIds) ? body.rowIds.filter(Boolean) : [];
  if (!rowIds.length) {
    res.status(400).json({ error: 'Tidak ada baris Final untuk dibuatkan Berita Acara Rekonsiliasi.' });
    return;
  }

  try {
    const baId = await db.transaction(async (tx) => {
      const tahun = Math.trunc(body.tahun || new Date().getFullYear());
      const bulan = clampStr(body.bulan || 'Semua Bulan', 40);
      const isAllMonths = !bulan || bulan.toLowerCase() === 'semua bulan' || bulan.toUpperCase() === 'ALL';
      const kodeOpd = role === 'opd' ? actor.kodeOpd : clampStr(body.kodeOpd || '', LIMITS.kodeOpd);
      const namaOpd = role === 'opd' ? actor.namaOpd : clampStr(body.namaOpd || '', LIMITS.namaOpd);

      // Enforce 3-role completeness across ALL transactions in the selected BA period
      const periodConds = [eq(realisasi.tahun, tahun)];
      if (!isAllMonths) periodConds.push(eq(realisasi.bulan, bulan));
      if (kodeOpd) periodConds.push(eq(realisasi.kodeOpd, kodeOpd));

      const periodRows = await tx
        .select()
        .from(realisasi)
        .where(and(...periodConds));

      if (!periodRows.length) {
        throw Object.assign(
          new Error('Belum ada transaksi realisasi pada periode Berita Acara yang dipilih.'),
          { status: 400 },
        );
      }

      const missingOpd = periodRows.filter((r) => !String(r.sumberDanaOpd || '').trim()).length;
      const missingPerbend = periodRows.filter((r) => !String(r.sumberDanaPerbend || '').trim()).length;
      const missingKasda = periodRows.filter((r) => !String(r.sumberDanaKasda || '').trim()).length;

      const incompleteRoles: string[] = [];
      if (missingOpd > 0) incompleteRoles.push(`Perangkat Daerah (${missingOpd} transaksi)`);
      if (missingPerbend > 0) incompleteRoles.push(`Perbendaharaan (${missingPerbend} transaksi)`);
      if (missingKasda > 0) incompleteRoles.push(`Kas Daerah (${missingKasda} transaksi)`);

      if (incompleteRoles.length > 0) {
        throw Object.assign(
          new Error(
            `Berita Acara Rekonsiliasi belum dapat dibuat. Masih ada transaksi pada periode yang dipilih yang belum selesai diisi oleh peran: ${incompleteRoles.join(', ')}.`,
          ),
          { status: 400 },
        );
      }

      const pendingRekonRows = periodRows.filter((r) => r.statusRekon === 'PERLU_REKON');
      if (pendingRekonRows.length > 0) {
        const pendingRoleSet = new Set<string>();
        for (const r of pendingRekonRows) {
          if (!r.usulanSumberDana) {
            pendingRoleSet.add('Perangkat Daerah');
            pendingRoleSet.add('Perbendaharaan');
            pendingRoleSet.add('Kas Daerah');
          } else {
            const approvals = Array.isArray(r.persetujuanRoles) ? r.persetujuanRoles : [];
            if (!approvals.includes('opd')) pendingRoleSet.add('Perangkat Daerah');
            if (!approvals.includes('perbend')) pendingRoleSet.add('Perbendaharaan');
            if (!approvals.includes('kasda')) pendingRoleSet.add('Kas Daerah');
          }
        }
        throw Object.assign(
          new Error(
            `Berita Acara Rekonsiliasi belum dapat dibuat. Masih terdapat ${pendingRekonRows.length} transaksi selisih pada periode ini yang belum selesai direkonsiliasi oleh peran: ${Array.from(pendingRoleSet).join(', ')}.`,
          ),
          { status: 400 },
        );
      }

      const selected = await tx
        .select()
        .from(realisasi)
        .where(
          role === 'opd'
            ? and(inArray(realisasi.id, rowIds), eq(realisasi.kodeOpd, actor.kodeOpd))
            : inArray(realisasi.id, rowIds),
        );
      const alreadyInActiveBa = await tx
        .select({ realisasiId: baRekonItems.realisasiId })
        .from(baRekonItems)
        .innerJoin(baRekon, eq(baRekonItems.baRekonId, baRekon.id))
        .where(
          and(
            inArray(baRekonItems.realisasiId, rowIds),
            ne(baRekon.statusBa, 'DIHAPUS'),
          ),
        );
      const activeBaRealisasiSet = new Set(alreadyInActiveBa.map((x) => x.realisasiId));

      const eligible = selected.filter(
        (r) =>
          (r.statusRekon === 'FINAL_OTOMATIS' || r.statusRekon === 'FINAL_REKON') &&
          !!String(r.sumberDanaOpd || '').trim() &&
          !!String(r.sumberDanaPerbend || '').trim() &&
          !!String(r.sumberDanaKasda || '').trim() &&
          !r.baRekonId &&
          !activeBaRealisasiSet.has(r.id),
      );
      if (!eligible.length) {
        throw Object.assign(
          new Error('Semua transaksi pada filter ini sudah masuk ke Berita Acara Rekonsiliasi (Draf/Final) atau belum berstatus Final.'),
          { status: 400 },
        );
      }

      const existingCountRes = await tx.select({ count: sql<number>`count(*)::int` }).from(baRekon);
      const seq = (existingCountRes[0]?.count ?? 0) + 1;
      const newBaId = sanitizeDocId(`ba_${tahun}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, LIMITS.docId);
      const nomorBa = buildNomorBa(tahun, seq, kodeOpd || undefined);
      const jumlahSamaOtomatis = eligible.filter((r) => r.statusRekon === 'FINAL_OTOMATIS').length;
      const jumlahSelisih = eligible.filter((r) => r.statusRekon === 'FINAL_REKON').length;
      const totalNilai = eligible.reduce((s, r) => s + (Number(r.nilaiRealisasi) || 0), 0);

      const lastOpdUid = [...eligible].reverse().find((r) => r.opdUpdatedBy)?.opdUpdatedBy || '';
      const lastPerbendUid = [...eligible].reverse().find((r) => r.perbendUpdatedBy)?.perbendUpdatedBy || '';
      const lastKasdaUid = [...eligible].reverse().find((r) => r.kasdaUpdatedBy)?.kasdaUpdatedBy || '';
      const profiles = await loadAllProfileLites(tx);
      const signers = buildBaSignersFromProfiles(profiles, {
        opdUid: lastOpdUid,
        perbendUid: lastPerbendUid,
        kasdaUid: lastKasdaUid,
        kodeOpd,
        namaOpd,
        manualOpd: body.penandatanganOpd,
        manualPerbend: body.penandatanganPerbend,
        manualKasda: body.penandatanganKasda,
      });

      await tx.insert(baRekon).values({
        id: newBaId,
        nomorBa: clampStr(nomorBa, LIMITS.nomorBa),
        judul: clampStr(
          `Berita Acara Rekonsiliasi Sumber Dana ${bulan} ${tahun}${namaOpd ? ` - ${namaOpd}` : ''}`,
          LIMITS.judulBa,
        ),
        tanggalBa: todayIso(),
        bulan,
        tahun,
        kodeOpd,
        namaOpd,
        statusBa: 'DRAFT',
        jumlahBaris: eligible.length,
        jumlahSamaOtomatis,
        jumlahSelisih,
        totalNilai,
        penandatanganOpd: formatSignerSummary(signers.opd),
        penandatanganPerbend: formatSignerSummary(signers.perbend),
        penandatanganKasda: formatSignerSummary(signers.kasda),
        penandatanganAdmin: '',
        signers,
        catatan: clampStr(body.catatan, LIMITS.catatanBa),
        createdBy: actor.uid,
      });

      const snapshotItems = eligible.map((r) => ({
        id: sanitizeDocId(`it_${newBaId}_${r.id}`, LIMITS.docId),
        baRekonId: newBaId,
        realisasiId: r.id,
        noSp2d: r.noSp2d,
        tanggalSp2d: r.tanggalSp2d || '',
        tanggalTransfer: r.tanggalTransfer || '',
        bulan: r.bulan,
        kodeOpd: r.kodeOpd,
        namaOpd: r.namaOpd,
        kodeSubKeg: r.kodeSubKeg,
        namaSubKeg: r.namaSubKeg,
        kodeAkun: r.kodeAkun,
        namaAkun: r.namaAkun,
        uraian: r.uraian || '',
        nilaiRealisasi: r.nilaiRealisasi,
        dpaSumberDana: r.dpaSumberDana,
        sumberDanaOpd: r.sumberDanaOpd,
        sumberDanaPerbend: r.sumberDanaPerbend,
        sumberDanaKasda: r.sumberDanaKasda,
        sumberDanaFinal: r.sumberDanaFinal,
        statusRekon: r.statusRekon,
        alasanRekon: clampStr(
          r.catatanRekon || (r.statusRekon === 'FINAL_OTOMATIS' ? 'Sama di ketiga pihak' : ''),
          LIMITS.catatan,
        ),
      }));

      for (const chunk of chunkArray(snapshotItems, 300)) {
        await tx.insert(baRekonItems).values(chunk);
      }

      for (const idChunk of chunkArray(eligible.map((r) => r.id), 500)) {
        await tx
          .update(realisasi)
          .set({ baRekonId: newBaId, updatedAt: new Date() })
          .where(inArray(realisasi.id, idChunk));
      }

      await tx.insert(riwayat).values({
        id: makeLogId('ba'),
        realisasiId: '',
        noSp2d: '',
        kodeOpd,
        aksi: 'BA_REKON',
        levelPengisian: 'SISTEM',
        nilaiLama: '',
        nilaiBaru: clampStr(nomorBa, LIMITS.sumberDana),
        catatan: clampStr(
          `Berita Acara Rekonsiliasi (${eligible.length} baris, ${jumlahSelisih} hasil rekonsiliasi selisih)`,
          LIMITS.catatan,
        ),
        actorUid: actor.uid,
        actorName: formatActorLabel(actor),
        actorRole: actor.role,
      });

      return newBaId;
    });

    res.json({ baId });
  } catch (error) {
    const e = error as { status?: number; message?: string };
    if (e.status) {
      res.status(e.status).json({ error: e.message });
      return;
    }
    sendDbError(res, 'POST /api/ba-rekon failed', error);
  }
});

app.get('/api/ba-rekon/:baId/items', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!requireActive(req, res)) return;
  const p = req.profile!;
  const baId = String(req.params['baId'] || '').trim();
  try {
    const items = await db
      .select()
      .from(baRekonItems)
      .where(
        p.role === 'opd'
          ? and(eq(baRekonItems.baRekonId, baId), eq(baRekonItems.kodeOpd, p.kodeOpd))
          : eq(baRekonItems.baRekonId, baId),
      )
      .orderBy(asc(baRekonItems.kodeOpd), asc(baRekonItems.noSp2d));

    // Enrich any older BA items missing tanggalSp2d / tanggalTransfer / uraian from realisasi
    const needIds = items
      .filter((it) => !it.tanggalSp2d || !it.uraian)
      .map((it) => it.realisasiId)
      .filter(Boolean);
    if (needIds.length > 0) {
      const srcRows = await db
        .select({
          id: realisasi.id,
          tanggalSp2d: realisasi.tanggalSp2d,
          tanggalTransfer: realisasi.tanggalTransfer,
          uraian: realisasi.uraian,
        })
        .from(realisasi)
        .where(inArray(realisasi.id, Array.from(new Set(needIds))));
      const srcMap = new Map(srcRows.map((s) => [s.id, s]));
      const enriched = items.map((it) => {
        const src = srcMap.get(it.realisasiId);
        if (!src) return it;
        return {
          ...it,
          tanggalSp2d: it.tanggalSp2d || src.tanggalSp2d || '',
          tanggalTransfer: it.tanggalTransfer || src.tanggalTransfer || '',
          uraian: it.uraian || src.uraian || '',
        };
      });
      res.json({ items: enriched });
      return;
    }

    res.json({ items });
  } catch (error) {
    sendDbError(res, 'GET /api/ba-rekon/:baId/items failed', error);
  }
});

app.post('/api/ba-rekon/:baId/finalize', requireAuth, async (req: AuthRequest, res: Response) => {
  const role = requireTriRole(req, res);
  if (!role) return;
  const actor = req.profile!;
  const baId = String(req.params['baId'] || '').trim();
  try {
    const updated = await db
      .update(baRekon)
      .set({
        statusBa: 'FINAL',
        hapusDiusulkanOlehRole: '',
        hapusDiusulkanOlehName: '',
        hapusAlasan: '',
        hapusPersetujuanRoles: [],
        updatedAt: new Date(),
      })
      .where(
        role === 'opd'
          ? and(eq(baRekon.id, baId), eq(baRekon.kodeOpd, actor.kodeOpd), eq(baRekon.statusBa, 'DRAFT'))
          : and(eq(baRekon.id, baId), eq(baRekon.statusBa, 'DRAFT')),
      )
      .returning({ id: baRekon.id });
    if (!updated.length) {
      res.status(404).json({ error: 'Draf Berita Acara Rekonsiliasi tidak ditemukan atau bukan milik Perangkat Daerah Anda.' });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    sendDbError(res, 'POST /api/ba-rekon/:baId/finalize failed', error);
  }
});

// 3-Role Consensus Draft Deletion: Step 1 — Propose deleting a DRAFT BA Rekon
app.post('/api/ba-rekon/:baId/propose-delete', requireAuth, async (req: AuthRequest, res: Response) => {
  const role = requireTriRole(req, res);
  if (!role) return;
  const actor = req.profile!;
  const baId = String(req.params['baId'] || '').trim();
  const body = req.body as { alasan?: string };
  const cleanAlasan = clampStr(body.alasan, LIMITS.catatan);

  if (!cleanAlasan) {
    res.status(400).json({ error: 'Alasan usulan penghapusan draf Berita Acara Rekonsiliasi wajib diisi.' });
    return;
  }

  try {
    const actorName = formatActorLabel(actor);
    const out = await db.transaction(async (tx) => {
      const found = await tx
        .select()
        .from(baRekon)
        .where(
          role === 'opd'
            ? and(eq(baRekon.id, baId), eq(baRekon.kodeOpd, actor.kodeOpd))
            : eq(baRekon.id, baId),
        )
        .limit(1);

      if (!found.length) {
        throw Object.assign(new Error('Berita Acara Rekonsiliasi tidak ditemukan atau bukan milik Perangkat Daerah Anda.'), { status: 404 });
      }
      const ba = found[0];
      if (ba.statusBa !== 'DRAFT') {
        throw Object.assign(
          new Error(
            ba.statusBa === 'FINAL'
              ? 'Berita Acara Rekonsiliasi yang sudah disahkan (Final) tidak dapat dihapus.'
              : 'Draf Berita Acara Rekonsiliasi ini sudah dihapus.',
          ),
          { status: 400 },
        );
      }

      const initialApprovals = [role];
      await tx
        .update(baRekon)
        .set({
          hapusDiusulkanOlehRole: role,
          hapusDiusulkanOlehName: actorName,
          hapusAlasan: cleanAlasan,
          hapusPersetujuanRoles: initialApprovals,
          updatedAt: new Date(),
        })
        .where(eq(baRekon.id, baId));

      await tx.insert(riwayat).values({
        id: makeLogId('ba_uhp'),
        realisasiId: '',
        noSp2d: '',
        kodeOpd: ba.kodeOpd,
        aksi: 'BA_REKON',
        levelPengisian: 'SISTEM',
        nilaiLama: clampStr(ba.nomorBa, LIMITS.sumberDana),
        nilaiBaru: 'USUL HAPUS DRAF (1/3)',
        catatan: cleanAlasan,
        actorUid: actor.uid,
        actorName,
        actorRole: role,
      });

      return { ok: true, persetujuanRoles: initialApprovals };
    });

    res.json(out);
  } catch (error) {
    const e = error as { status?: number; message?: string };
    if (e.status) {
      res.status(e.status).json({ error: e.message });
      return;
    }
    sendDbError(res, 'POST /api/ba-rekon/:baId/propose-delete failed', error);
  }
});

// 3-Role Consensus Draft Deletion: Step 2 — Approve deletion; 3/3 soft-deletes draft & releases rows
app.post('/api/ba-rekon/:baId/approve-delete', requireAuth, async (req: AuthRequest, res: Response) => {
  const role = requireTriRole(req, res);
  if (!role) return;
  const actor = req.profile!;
  const baId = String(req.params['baId'] || '').trim();

  try {
    const actorName = formatActorLabel(actor);
    const out = await db.transaction(async (tx) => {
      const found = await tx
        .select()
        .from(baRekon)
        .where(
          role === 'opd'
            ? and(eq(baRekon.id, baId), eq(baRekon.kodeOpd, actor.kodeOpd))
            : eq(baRekon.id, baId),
        )
        .limit(1);

      if (!found.length) {
        throw Object.assign(new Error('Berita Acara Rekonsiliasi tidak ditemukan atau bukan milik Perangkat Daerah Anda.'), { status: 404 });
      }
      const ba = found[0];
      if (ba.statusBa !== 'DRAFT' || !ba.hapusDiusulkanOlehRole) {
        throw Object.assign(new Error('Tidak ada usulan penghapusan aktif untuk draf Berita Acara Rekonsiliasi ini.'), { status: 400 });
      }

      const curApprovals = Array.isArray(ba.hapusPersetujuanRoles) ? ba.hapusPersetujuanRoles : [];
      if (curApprovals.includes(role)) {
        throw Object.assign(new Error('Peran Anda sudah menyetujui penghapusan draf Berita Acara Rekonsiliasi ini.'), { status: 400 });
      }

      const nextApprovals = Array.from(new Set([...curApprovals, role]));
      const consensusReached = THREE_ROLES.every((tr) => nextApprovals.includes(tr));

      if (consensusReached) {
        await tx
          .update(baRekon)
          .set({
            statusBa: 'DIHAPUS',
            hapusPersetujuanRoles: nextApprovals,
            deletedAt: new Date(),
            deletedBySummary: 'Disetujui Tiga Pihak (Perangkat Daerah, Perbendaharaan, Kas Daerah)',
            updatedAt: new Date(),
          })
          .where(eq(baRekon.id, baId));

        // Release realisasi rows so they can be included in a new BA Rekon
        await tx
          .update(realisasi)
          .set({ baRekonId: '', updatedAt: new Date() })
          .where(eq(realisasi.baRekonId, baId));
      } else {
        await tx
          .update(baRekon)
          .set({
            hapusPersetujuanRoles: nextApprovals,
            updatedAt: new Date(),
          })
          .where(eq(baRekon.id, baId));
      }

      await tx.insert(riwayat).values({
        id: makeLogId('ba_shp'),
        realisasiId: '',
        noSp2d: '',
        kodeOpd: ba.kodeOpd,
        aksi: 'BA_REKON',
        levelPengisian: 'SISTEM',
        nilaiLama: clampStr(ba.nomorBa, LIMITS.sumberDana),
        nilaiBaru: consensusReached
          ? 'DRAF DIHAPUS (3/3 SETUJU)'
          : `SETUJU HAPUS DRAF (${nextApprovals.length}/3)`,
        catatan: clampStr(
          consensusReached
            ? `Draf Berita Acara Rekonsiliasi dihapus berdasarkan konsensus tiga pihak. Alasan: ${ba.hapusAlasan}`
            : `Menyetujui usulan hapus draf Berita Acara Rekonsiliasi (${nextApprovals.length}/3 pihak)`,
          LIMITS.catatan,
        ),
        actorUid: actor.uid,
        actorName,
        actorRole: role,
      });

      return { approved: true, deleted: consensusReached, persetujuanRoles: nextApprovals };
    });

    res.json(out);
  } catch (error) {
    const e = error as { status?: number; message?: string };
    if (e.status) {
      res.status(e.status).json({ error: e.message });
      return;
    }
    sendDbError(res, 'POST /api/ba-rekon/:baId/approve-delete failed', error);
  }
});

// 3-Role Consensus Draft Deletion: Step 3 — Reject/Cancel deletion proposal
app.post('/api/ba-rekon/:baId/reject-delete', requireAuth, async (req: AuthRequest, res: Response) => {
  const role = requireTriRole(req, res);
  if (!role) return;
  const actor = req.profile!;
  const baId = String(req.params['baId'] || '').trim();
  const body = req.body as { alasan?: string };
  const cleanAlasan = clampStr(body.alasan, LIMITS.catatan);

  try {
    const actorName = formatActorLabel(actor);
    const out = await db.transaction(async (tx) => {
      const found = await tx
        .select()
        .from(baRekon)
        .where(
          role === 'opd'
            ? and(eq(baRekon.id, baId), eq(baRekon.kodeOpd, actor.kodeOpd))
            : eq(baRekon.id, baId),
        )
        .limit(1);

      if (!found.length) {
        throw Object.assign(new Error('Berita Acara Rekonsiliasi tidak ditemukan atau bukan milik Perangkat Daerah Anda.'), { status: 404 });
      }
      const ba = found[0];
      if (ba.statusBa !== 'DRAFT' || !ba.hapusDiusulkanOlehRole) {
        throw Object.assign(new Error('Tidak ada usulan penghapusan aktif untuk draf Berita Acara Rekonsiliasi ini.'), { status: 400 });
      }

      await tx
        .update(baRekon)
        .set({
          hapusDiusulkanOlehRole: '',
          hapusDiusulkanOlehName: '',
          hapusAlasan: '',
          hapusPersetujuanRoles: [],
          updatedAt: new Date(),
        })
        .where(eq(baRekon.id, baId));

      await tx.insert(riwayat).values({
        id: makeLogId('ba_thp'),
        realisasiId: '',
        noSp2d: '',
        kodeOpd: ba.kodeOpd,
        aksi: 'BA_REKON',
        levelPengisian: 'SISTEM',
        nilaiLama: clampStr(ba.nomorBa, LIMITS.sumberDana),
        nilaiBaru: 'BATAL HAPUS DRAF',
        catatan: cleanAlasan || 'Usulan penghapusan draf Berita Acara Rekonsiliasi ditolak / dibatalkan.',
        actorUid: actor.uid,
        actorName,
        actorRole: role,
      });

      return { rejected: true };
    });

    res.json(out);
  } catch (error) {
    const e = error as { status?: number; message?: string };
    if (e.status) {
      res.status(e.status).json({ error: e.message });
      return;
    }
    sendDbError(res, 'POST /api/ba-rekon/:baId/reject-delete failed', error);
  }
});

// Admin sample seeding & cleanup
app.post('/api/admin/seed-sample', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!requireAdmin(req, res)) return;
  const actor = req.profile!;
  const tahun = new Date().getFullYear();

  try {
    await db.transaction(async (tx) => {
      await tx
        .insert(opdList)
        .values([
          { id: 'opd_101', kodeOpd: '1.01.01', namaOpd: 'Dinas Pendidikan dan Kebudayaan' },
          { id: 'opd_102', kodeOpd: '1.02.01', namaOpd: 'Dinas Kesehatan' },
          { id: 'opd_103', kodeOpd: '1.03.01', namaOpd: 'Dinas Pekerjaan Umum dan Penataan Ruang' },
        ])
        .onConflictDoNothing();

      await tx
        .insert(masterSumberDana)
        .values([
          { id: `sd_${tahun}_dau`, namaSumber: 'Dana Alokasi Umum (DAU)', tahun },
          { id: `sd_${tahun}_dau_sg`, namaSumber: 'DAU Specific Grant', tahun },
          { id: `sd_${tahun}_dak_f`, namaSumber: 'DAK Fisik', tahun },
          { id: `sd_${tahun}_dak_nf`, namaSumber: 'DAK Non Fisik (BOK/BOS)', tahun },
          { id: `sd_${tahun}_pad`, namaSumber: 'Pendapatan Asli Daerah (PAD)', tahun },
          { id: `sd_${tahun}_dbh`, namaSumber: 'Dana Bagi Hasil (DBH)', tahun },
        ])
        .onConflictDoNothing();

      await tx
        .insert(dpaItems)
        .values([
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
        ])
        .onConflictDoNothing();

      await tx
        .insert(realisasi)
        .values([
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
            opdUpdatedBy: actor.uid,
            perbendUpdatedBy: actor.uid,
            kasdaUpdatedBy: actor.uid,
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
            opdUpdatedBy: actor.uid,
            perbendUpdatedBy: actor.uid,
            kasdaUpdatedBy: actor.uid,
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
            statusRekon: 'MENUNGGU',
            isLocked: false,
            opdUpdatedBy: actor.uid,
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
            opdUpdatedBy: actor.uid,
            perbendUpdatedBy: actor.uid,
            kasdaUpdatedBy: actor.uid,
          },
        ])
        .onConflictDoNothing();
    });

    res.json({ ok: true });
  } catch (error) {
    sendDbError(res, 'POST /api/admin/seed-sample failed', error);
  }
});

app.post('/api/admin/delete-sample', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!requireAdmin(req, res)) return;
  const actor = req.profile!;
  const sampleRlIds = ['rl_sample_001', 'rl_sample_002', 'rl_sample_003', 'rl_sample_004'];
  const sampleDpaIds = ['dpa_smp_1', 'dpa_smp_2', 'dpa_smp_3', 'dpa_smp_4'];
  try {
    await db.transaction(async (tx) => {
      await tx.delete(realisasi).where(inArray(realisasi.id, sampleRlIds));
      await tx.delete(dpaItems).where(inArray(dpaItems.id, sampleDpaIds));
      await tx.insert(riwayat).values({
        id: makeLogId('del_smp'),
        realisasiId: '',
        noSp2d: '',
        kodeOpd: '',
        aksi: 'IMPOR_DATA',
        levelPengisian: 'SISTEM',
        nilaiLama: 'Data contoh',
        nilaiBaru: 'DIHAPUS',
        catatan: 'Menghapus data contoh APBD (rl_sample_* & dpa_smp_*)',
        actorUid: actor.uid,
        actorName: clampStr(actor.displayName || actor.email, LIMITS.displayName),
        actorRole: actor.role,
      });
    });
    res.json({ deletedRealisasi: sampleRlIds.length, deletedDpa: sampleDpaIds.length });
  } catch (error) {
    sendDbError(res, 'POST /api/admin/delete-sample failed', error);
  }
});

app.post('/api/admin/delete-realisasi', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!requireAdmin(req, res)) return;
  const actor = req.profile!;
  const { ids, label } = req.body as { ids?: string[]; label?: string };
  const cleanIds = Array.isArray(ids) ? ids.filter(Boolean) : [];
  if (!cleanIds.length) {
    res.json({ deleted: 0 });
    return;
  }
  try {
    await db.transaction(async (tx) => {
      for (const chunk of chunkArray(cleanIds, 500)) {
        await tx.delete(realisasi).where(inArray(realisasi.id, chunk));
      }
      await tx.insert(riwayat).values({
        id: makeLogId('del_rl'),
        realisasiId: '',
        noSp2d: '',
        kodeOpd: '',
        aksi: 'IMPOR_DATA',
        levelPengisian: 'SISTEM',
        nilaiLama: `${cleanIds.length} baris`,
        nilaiBaru: 'DIHAPUS',
        catatan: clampStr(`Hapus data realisasi: ${label || '-'}`, LIMITS.catatan),
        actorUid: actor.uid,
        actorName: clampStr(actor.displayName || actor.email, LIMITS.displayName),
        actorRole: actor.role,
      });
    });
    res.json({ deleted: cleanIds.length });
  } catch (error) {
    sendDbError(res, 'POST /api/admin/delete-realisasi failed', error);
  }
});

app.post('/api/admin/clear-all', requireAuth, async (req: AuthRequest, res: Response) => {
  if (!requireAdmin(req, res)) return;
  const actor = req.profile!;
  try {
    const counts = await db.transaction(async (tx) => {
      const [rlC] = await tx.select({ c: sql<number>`count(*)::int` }).from(realisasi);
      const [lkC] = await tx.select({ c: sql<number>`count(*)::int` }).from(sp2dLocks);
      const [baC] = await tx.select({ c: sql<number>`count(*)::int` }).from(baRekon);
      const [dpaC] = await tx.select({ c: sql<number>`count(*)::int` }).from(dpaItems);
      const [sdC] = await tx.select({ c: sql<number>`count(*)::int` }).from(masterSumberDana);
      const [opdC] = await tx.select({ c: sql<number>`count(*)::int` }).from(opdList);

      await tx.delete(realisasi);
      await tx.delete(sp2dLocks);
      await tx.delete(baRekon);
      await tx.delete(dpaItems);
      await tx.delete(masterSumberDana);
      await tx.delete(opdList);

      const resCounts = {
        realisasi: rlC?.c ?? 0,
        sp2dLocks: lkC?.c ?? 0,
        baRekon: baC?.c ?? 0,
        dpaItems: dpaC?.c ?? 0,
        masterSumberDana: sdC?.c ?? 0,
        opdList: opdC?.c ?? 0,
      };
      const total = Object.values(resCounts).reduce((a, b) => a + b, 0);

      await tx.insert(riwayat).values({
        id: makeLogId('clr_all'),
        realisasiId: '',
        noSp2d: '',
        kodeOpd: '',
        aksi: 'IMPOR_DATA',
        levelPengisian: 'SISTEM',
        nilaiLama: `${total} baris`,
        nilaiBaru: 'DIKOSONGKAN',
        catatan: clampStr(
          `Kosongkan data impor: Realisasi ${resCounts.realisasi}, DPA ${resCounts.dpaItems}, OPD ${resCounts.opdList}, SumberDana ${resCounts.masterSumberDana}, Kunci ${resCounts.sp2dLocks}, BA ${resCounts.baRekon}`,
          LIMITS.catatan,
        ),
        actorUid: actor.uid,
        actorName: clampStr(actor.displayName || actor.email, LIMITS.displayName),
        actorRole: actor.role,
      });

      return resCounts;
    });

    res.json(counts);
  } catch (error) {
    sendDbError(res, 'POST /api/admin/clear-all failed', error);
  }
});

// Mount Vite in dev or static dist/ in prod
async function start() {
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CERMAT CLOUD listening on http://0.0.0.0:${PORT}`);
  });
}

start().catch((err) => {
  console.error('Server startup failed:', err);
  process.exit(1);
});
