import { authFetch } from '../firebase';
import type {
  BaRekon,
  BaRekonItem,
  DpaItem,
  InputLevel,
  LocalAccountRole,
  LocalAccountSummary,
  MasterSumberDana,
  OpdItem,
  RealisasiItem,
  RegisterSp2dItem,
  RegisterSp2dSummary,
  RiwayatLog,
  UnmatchedRealisasiSp2d,
  UserProfile,
  UserRole,
} from '../types';
import type { ParsedDpaRow, ParsedRealisasiRow, ParsedRegisterSp2dRow } from './excelEngine';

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
  opdList?: OpdItem[];
  allOpdOptions?: OpdItem[];
  masterSources?: MasterSumberDana[];
  dpaItems?: DpaItem[];
  realisasi?: RealisasiItem[];
  baList?: BaRekon[];
  riwayat?: RiwayatLog[];
  riwayatTotal?: number;
  users?: UserProfile[];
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

export async function listLocalAccounts(scope?: 'cermat'): Promise<LocalAccountSummary[]> {
  const qs = scope ? `?scope=${encodeURIComponent(scope)}` : '';
  const res = await authFetch(`/api/admin/local-accounts${qs}`);
  const data = await readJson<{ accounts: LocalAccountSummary[] }>(res);
  return data.accounts;
}

export async function upsertLocalAccount(payload: {
  username: string;
  password: string;
  displayName?: string;
  role: LocalAccountRole;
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

export async function fetchPublicYears(): Promise<{
  years: number[];
  latestDataYear: number | null;
}> {
  const res = await fetch('/api/public/years');
  return readJson(res);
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

export async function fetchWorkspace(include?: string[], tahun?: string): Promise<WorkspacePayload> {
  const params = new URLSearchParams();
  if (include && include.length) params.set('include', include.join(','));
  if (tahun && tahun.trim() && tahun.trim().toUpperCase() !== 'ALL') {
    params.set('tahun', tahun.trim());
  }
  const qs = params.toString() ? `?${params.toString()}` : '';
  const res = await authFetch(`/api/workspace${qs}`);
  return readJson<WorkspacePayload>(res);
}

export async function fetchWorkspaceVersion(): Promise<{
  version: string;
  dpaSignature: string;
  riwayatTotal: number;
  serverTime: string;
}> {
  const res = await authFetch('/api/workspace/version');
  return readJson(res);
}

export async function fetchRiwayatPage(params: {
  page?: number;
  pageSize?: number;
  aksi?: string;
  search?: string;
}): Promise<{ items: RiwayatLog[]; total: number; page: number; pageSize: number }> {
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.pageSize) qs.set('pageSize', String(params.pageSize));
  if (params.aksi && params.aksi !== 'ALL') qs.set('aksi', params.aksi);
  if (params.search?.trim()) qs.set('search', params.search.trim());
  const res = await authFetch(`/api/riwayat?${qs.toString()}`);
  return readJson(res);
}

export async function fetchAllRiwayatForExport(): Promise<RiwayatLog[]> {
  const res = await authFetch('/api/riwayat?all=true');
  const data = await readJson<{ items: RiwayatLog[] }>(res);
  return data.items;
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

export type DpaImportMode = 'PARTIAL' | 'SYNC_OPD' | 'SYNC_YEAR';

export async function importDpaToDb(
  rows: ParsedDpaRow[],
  opds: { id: string; kodeOpd: string; namaOpd: string }[],
  sources: { id: string; namaSumber: string; tahun: number }[],
  options: {
    mode: DpaImportMode;
    tahun: number;
    syncOpenRealisasi?: boolean;
  },
  onProgress?: (text: string) => void,
): Promise<{
  dpaCount: number;
  dpaNew: number;
  dpaUpdated: number;
  dpaDeleted: number;
  paguBefore: number;
  paguAfter: number;
  refreshedRealisasiCount: number;
  opdCount: number;
  sourceCount: number;
}> {
  const opdCodes = Array.from(new Set(rows.map((r) => r.kodeOpd).filter(Boolean)));
  const scopeRes = await authFetch('/api/import/dpa/scope-stats', {
    method: 'POST',
    body: JSON.stringify({
      tahun: options.tahun,
      mode: options.mode,
      opdCodes,
    }),
  });
  const scopeBefore = await readJson<{ rowCount: number; totalPagu: number }>(scopeRes);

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
        skipLog: true,
      }),
    });
    const out = await readJson<{ dpaNew: number; dpaUpdated: number }>(res);
    totalNew += out.dpaNew;
    totalUpdated += out.dpaUpdated;
  }

  onProgress?.('Menyelaraskan data DPA pergeseran dan menyegarkan pembanding realisasi terbuka...');
  const finRes = await authFetch('/api/import/dpa/finalize', {
    method: 'POST',
    body: JSON.stringify({
      mode: options.mode,
      tahun: options.tahun,
      importedIds: rows.map((r) => r.id),
      opdCodes,
      dpaNew: totalNew,
      dpaUpdated: totalUpdated,
      paguBefore: scopeBefore.totalPagu,
      rowCountBefore: scopeBefore.rowCount,
      syncOpenRealisasi: options.syncOpenRealisasi !== false,
      sourceCount: sources.length,
      opdCount: opds.length,
    }),
  });
  const fin = await readJson<{
    dpaDeleted: number;
    paguBefore: number;
    paguAfter: number;
    refreshedRealisasiCount: number;
  }>(finRes);

  return {
    dpaCount: rows.length,
    dpaNew: totalNew,
    dpaUpdated: totalUpdated,
    dpaDeleted: fin.dpaDeleted,
    paguBefore: fin.paguBefore,
    paguAfter: fin.paguAfter,
    refreshedRealisasiCount: fin.refreshedRealisasiCount,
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

export async function submitRoleBulkFundingSources(
  items: Array<{ ids: string[]; sumberDana: string }>,
  level: InputLevel = 'SISTEM',
  catatan = '',
): Promise<{ updated: number; skippedLocked: number; autoFinalCount: number; autoBaCount?: number }> {
  const res = await authFetch('/api/realisasi/submit-role-bulk', {
    method: 'POST',
    body: JSON.stringify({ items, level, catatan }),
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

export async function finalizeBaRekon(
  baId: string,
): Promise<{ ok: boolean; finalized: boolean; persetujuanRoles: string[] }> {
  const res = await authFetch(`/api/ba-rekon/${encodeURIComponent(baId)}/finalize`, {
    method: 'POST',
  });
  return readJson(res);
}

export async function rejectFinalizeBaRekon(
  baId: string,
  alasan = '',
): Promise<{ rejected: boolean }> {
  const res = await authFetch(`/api/ba-rekon/${encodeURIComponent(baId)}/reject-finalize`, {
    method: 'POST',
    body: JSON.stringify({ alasan }),
  });
  return readJson(res);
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

export interface RegisterSp2dResponse {
  items: RegisterSp2dItem[];
  summary: RegisterSp2dSummary;
  unmatchedRealisasiSp2d: UnmatchedRealisasiSp2d[];
}

export async function fetchRegisterSp2d(tahun?: number | string): Promise<RegisterSp2dResponse> {
  const qs =
    tahun !== undefined && String(tahun).trim() && String(tahun).toUpperCase() !== 'ALL'
      ? `?tahun=${encodeURIComponent(String(tahun).trim())}`
      : '';
  const res = await authFetch(`/api/register-sp2d${qs}`);
  return readJson<RegisterSp2dResponse>(res);
}

export async function importRegisterSp2dToDb(
  rows: ParsedRegisterSp2dRow[],
  skipExisting: boolean,
  onProgress?: (text: string) => void,
): Promise<{ inserted: number; updated: number; skipped: number }> {
  const CHUNK = 500;
  let inserted = 0;
  let updated = 0;
  let skipped = 0;

  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    const isLast = i + CHUNK >= rows.length;
    onProgress?.(
      `Menyimpan Register SP2D ${Math.min(i + chunk.length, rows.length).toLocaleString('id-ID')} / ${rows.length.toLocaleString('id-ID')}...`,
    );
    const res = await authFetch('/api/import/register-sp2d', {
      method: 'POST',
      body: JSON.stringify({
        rows: chunk,
        skipExisting,
        writeAuditLog: isLast,
      }),
    });
    const part = await readJson<{ inserted: number; updated: number; skipped: number }>(res);
    inserted += part.inserted;
    updated += part.updated;
    skipped += part.skipped;
  }

  return { inserted, updated, skipped };
}

export async function deleteRegisterSp2d(tahun?: number): Promise<{ deleted: number }> {
  const qs = tahun && Number.isFinite(tahun) ? `?tahun=${encodeURIComponent(String(tahun))}` : '';
  const res = await authFetch(`/api/register-sp2d${qs}`, { method: 'DELETE' });
  return readJson<{ deleted: number }>(res);
}
