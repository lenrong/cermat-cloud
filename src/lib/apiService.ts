import { authFetch } from '../firebase';
import type {
  BaRekon,
  BaRekonItem,
  DpaItem,
  InputLevel,
  LocalAccountSummary,
  MasterSumberDana,
  OpdItem,
  RealisasiItem,
  RiwayatLog,
  UserProfile,
  UserRole,
} from '../types';
import type { ParsedDpaRow, ParsedRealisasiRow } from './excelEngine';

async function readJson<T>(res: Response): Promise<T> {
  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  if (!res.ok) {
    const errMsg =
      payload && typeof payload === 'object' && 'error' in payload
        ? String((payload as { error?: unknown }).error || 'Permintaan gagal.')
        : `Permintaan gagal (${res.status}).`;
    throw new Error(errMsg);
  }
  return payload as T;
}

export interface WorkspacePayload {
  opdList: OpdItem[];
  allOpdOptions?: OpdItem[];
  masterSources: MasterSumberDana[];
  dpaItems: DpaItem[];
  realisasi: RealisasiItem[];
  baList: BaRekon[];
  riwayat: RiwayatLog[];
  users: UserProfile[];
}

export async function loginWithLocalAccount(
  username: string,
  password: string,
): Promise<{ token: string; profile: UserProfile }> {
  const res = await fetch('/api/auth/local-login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  return readJson<{ token: string; profile: UserProfile }>(res);
}

export async function logoutLocalAccount(): Promise<void> {
  const res = await authFetch('/api/auth/local-logout', { method: 'POST' });
  await readJson(res);
}

export async function listLocalAccounts(): Promise<LocalAccountSummary[]> {
  const res = await authFetch('/api/admin/local-accounts');
  const data = await readJson<{ accounts: LocalAccountSummary[] }>(res);
  return data.accounts;
}

export async function upsertLocalAccount(payload: {
  username: string;
  password: string;
  displayName?: string;
  role: 'opd' | 'perbend' | 'kasda';
  kodeOpd?: string;
}): Promise<LocalAccountSummary> {
  const res = await authFetch('/api/admin/local-accounts', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  const data = await readJson<{ account: LocalAccountSummary }>(res);
  return data.account;
}

export async function generateAllLocalAccounts(password: string): Promise<{
  createdCount: number;
  opdCount: number;
  accounts: LocalAccountSummary[];
}> {
  const res = await authFetch('/api/admin/local-accounts/generate-all', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
  return readJson(res);
}

export async function updateLocalAccount(
  id: string,
  patch: { isActive?: boolean; password?: string },
): Promise<LocalAccountSummary> {
  const res = await authFetch(`/api/admin/local-accounts/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  const data = await readJson<{ account: LocalAccountSummary }>(res);
  return data.account;
}

export async function deleteLocalAccount(id: string): Promise<void> {
  const res = await authFetch(`/api/admin/local-accounts/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  await readJson(res);
}

export async function fetchMe(): Promise<UserProfile> {
  const res = await authFetch('/api/me');
  const data = await readJson<{ profile: UserProfile }>(res);
  return data.profile;
}

export async function updateMyProfile(payload: {
  displayName: string;
  nip: string;
  jabatan: string;
  pangkatGolongan: string;
  noHp: string;
}): Promise<UserProfile> {
  const res = await authFetch('/api/me/profile', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  const data = await readJson<{ profile: UserProfile }>(res);
  return data.profile;
}

export async function fetchWorkspace(): Promise<WorkspacePayload> {
  const res = await authFetch('/api/workspace');
  return readJson<WorkspacePayload>(res);
}

export async function listUsers(): Promise<UserProfile[]> {
  const res = await authFetch('/api/users');
  const data = await readJson<{ users: UserProfile[] }>(res);
  return data.users;
}

export async function updateUserRole(
  targetUid: string,
  role: UserRole,
  kodeOpd: string,
  namaOpd: string,
  displayName: string,
): Promise<void> {
  const res = await authFetch(`/api/users/${encodeURIComponent(targetUid)}`, {
    method: 'PATCH',
    body: JSON.stringify({ role, kodeOpd, namaOpd, displayName }),
  });
  await readJson(res);
}

export async function importDpaToDb(
  rows: ParsedDpaRow[],
  opds: { id: string; kodeOpd: string; namaOpd: string }[],
  sources: { id: string; namaSumber: string; tahun: number }[],
  onProgress?: (text: string) => void,
): Promise<{ dpaCount: number; dpaNew: number; dpaUpdated: number; opdCount: number; sourceCount: number }> {
  const chunkSize = 2000;
  let totalNew = 0;
  let totalUpdated = 0;

  for (let i = 0; i < rows.length; i += chunkSize) {
    const slice = rows.slice(i, i + chunkSize);
    const isFirst = i === 0;
    onProgress?.(
      `Menyimpan DPA ${Math.min(i + slice.length, rows.length).toLocaleString('id-ID')} / ${rows.length.toLocaleString('id-ID')} baris ke PostgreSQL...`,
    );
    const res = await authFetch('/api/import/dpa', {
      method: 'POST',
      body: JSON.stringify({
        rows: slice,
        opds: isFirst ? opds : [],
        sources: isFirst ? sources : [],
      }),
    });
    const out = await readJson<{ dpaNew: number; dpaUpdated: number }>(res);
    totalNew += out.dpaNew;
    totalUpdated += out.dpaUpdated;
  }

  return {
    dpaCount: rows.length,
    dpaNew: totalNew,
    dpaUpdated: totalUpdated,
    opdCount: opds.length,
    sourceCount: sources.length,
  };
}

export async function importRealisasiToDb(
  rows: ParsedRealisasiRow[],
  opds: { id: string; kodeOpd: string; namaOpd: string }[],
  skipExisting = true,
  onProgress?: (text: string) => void,
): Promise<{ imported: number; inserted: number; updated: number; skipped: number }> {
  const chunkSize = 2000;
  let inserted = 0;
  let updated = 0;
  let skipped = 0;

  for (let i = 0; i < rows.length; i += chunkSize) {
    const slice = rows.slice(i, i + chunkSize);
    const isFirst = i === 0;
    onProgress?.(
      `Menyimpan Realisasi ${Math.min(i + slice.length, rows.length).toLocaleString('id-ID')} / ${rows.length.toLocaleString('id-ID')} baris ke PostgreSQL...`,
    );
    const res = await authFetch('/api/import/realisasi', {
      method: 'POST',
      body: JSON.stringify({
        rows: slice,
        opds: isFirst ? opds : [],
        skipExisting,
      }),
    });
    const out = await readJson<{ inserted: number; updated: number; skipped: number }>(res);
    inserted += out.inserted;
    updated += out.updated;
    skipped += out.skipped;
  }

  return { imported: rows.length, inserted, updated, skipped };
}

export async function submitRoleFundingSource(
  targetRows: RealisasiItem[],
  sumberDana: string,
  level: InputLevel,
  catatan = '',
): Promise<{ updated: number; skippedLocked: number; autoFinalCount: number; autoBaCount?: number }> {
  const res = await authFetch('/api/realisasi/submit-role', {
    method: 'POST',
    body: JSON.stringify({
      ids: targetRows.map((r) => r.id),
      sumberDana,
      level,
      catatan,
    }),
  });
  return readJson(res);
}

export async function toggleSp2dLock(
  rowsForSp2d: RealisasiItem[],
  lock: boolean,
  reason: string,
): Promise<void> {
  if (!rowsForSp2d.length) return;
  const res = await authFetch('/api/realisasi/toggle-lock', {
    method: 'POST',
    body: JSON.stringify({
      ids: rowsForSp2d.map((r) => r.id),
      noSp2d: rowsForSp2d[0].noSp2d,
      kodeOpd: rowsForSp2d[0].kodeOpd,
      lock,
      reason,
    }),
  });
  await readJson(res);
}

export async function proposeReconciliation(
  ids: string[],
  finalSumberDana: string,
  catatan: string,
): Promise<{ proposedCount: number; skippedCount: number }> {
  const res = await authFetch('/api/realisasi/rekon/propose', {
    method: 'POST',
    body: JSON.stringify({ ids, finalSumberDana, catatan }),
  });
  return readJson(res);
}

export async function approveReconciliation(
  ids: string[],
): Promise<{ approvedCount: number; finalizedCount: number; skippedCount: number; autoBaCount: number }> {
  const res = await authFetch('/api/realisasi/rekon/approve', {
    method: 'POST',
    body: JSON.stringify({ ids }),
  });
  return readJson(res);
}

export async function rejectReconciliation(
  ids: string[],
  catatan: string,
): Promise<{ rejectedCount: number }> {
  const res = await authFetch('/api/realisasi/rekon/reject', {
    method: 'POST',
    body: JSON.stringify({ ids, catatan }),
  });
  return readJson(res);
}

export async function generateBaRekon(params: {
  rows: RealisasiItem[];
  bulan: string;
  tahun: number;
  kodeOpd: string;
  namaOpd: string;
  penandatanganOpd: string;
  penandatanganPerbend: string;
  penandatanganKasda: string;
  penandatanganAdmin?: string;
  catatan: string;
}): Promise<string> {
  const res = await authFetch('/api/ba-rekon', {
    method: 'POST',
    body: JSON.stringify({
      rowIds: params.rows.map((r) => r.id),
      bulan: params.bulan,
      tahun: params.tahun,
      kodeOpd: params.kodeOpd,
      namaOpd: params.namaOpd,
      penandatanganOpd: params.penandatanganOpd,
      penandatanganPerbend: params.penandatanganPerbend,
      penandatanganKasda: params.penandatanganKasda,
      penandatanganAdmin: '',
      catatan: params.catatan,
    }),
  });
  const data = await readJson<{ baId: string }>(res);
  return data.baId;
}

export async function listBaRekonItems(baId: string): Promise<BaRekonItem[]> {
  const res = await authFetch(`/api/ba-rekon/${encodeURIComponent(baId)}/items`);
  const data = await readJson<{ items: BaRekonItem[] }>(res);
  return data.items;
}

export async function finalizeBaRekon(baId: string): Promise<void> {
  const res = await authFetch(`/api/ba-rekon/${encodeURIComponent(baId)}/finalize`, {
    method: 'POST',
  });
  await readJson(res);
}

export async function proposeDeleteBaDraft(
  baId: string,
  alasan: string,
): Promise<{ ok: boolean; persetujuanRoles: string[] }> {
  const res = await authFetch(`/api/ba-rekon/${encodeURIComponent(baId)}/propose-delete`, {
    method: 'POST',
    body: JSON.stringify({ alasan }),
  });
  return readJson(res);
}

export async function approveDeleteBaDraft(
  baId: string,
): Promise<{ approved: boolean; deleted: boolean; persetujuanRoles: string[] }> {
  const res = await authFetch(`/api/ba-rekon/${encodeURIComponent(baId)}/approve-delete`, {
    method: 'POST',
  });
  return readJson(res);
}

export async function rejectDeleteBaDraft(
  baId: string,
  alasan = '',
): Promise<{ rejected: boolean }> {
  const res = await authFetch(`/api/ba-rekon/${encodeURIComponent(baId)}/reject-delete`, {
    method: 'POST',
    body: JSON.stringify({ alasan }),
  });
  return readJson(res);
}

export async function seedSampleDataset(): Promise<void> {
  const res = await authFetch('/api/admin/seed-sample', { method: 'POST' });
  await readJson(res);
}

export async function deleteSampleDataset(): Promise<{ deletedRealisasi: number; deletedDpa: number }> {
  const res = await authFetch('/api/admin/delete-sample', { method: 'POST' });
  return readJson(res);
}

export async function deleteRealisasiByIds(ids: string[], label: string): Promise<number> {
  const res = await authFetch('/api/admin/delete-realisasi', {
    method: 'POST',
    body: JSON.stringify({ ids, label }),
  });
  const data = await readJson<{ deleted: number }>(res);
  return data.deleted;
}

export async function clearAllImportedData(): Promise<Record<string, number>> {
  const res = await authFetch('/api/admin/clear-all', { method: 'POST' });
  return readJson(res);
}
