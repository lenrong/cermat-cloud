import { useCallback, useEffect, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { AKSI_LABELS, ROLE_LABELS, type RiwayatAksi, type RiwayatLog, type UserRole } from '../types';
import { fetchAllRiwayatForExport, fetchRiwayatPage } from '../lib/apiService';
import { exportAuditTrail } from '../lib/excelEngine';
import { formatDateTimeIndo } from '../lib/reconcile';

const LEVEL_LABELS: Record<string, string> = {
  SP2D: 'Surat Perintah Pencairan Dana (SP2D)',
  SUB_KEGIATAN: 'Sub Kegiatan',
  REKENING: 'Rekening / Akun',
  SISTEM: 'Sistem',
};

const PAGE_SIZE = 50;

interface RiwayatViewProps {
  initialRiwayat: RiwayatLog[];
  initialTotal: number;
  refreshKey?: string;
}

export function RiwayatView({ initialRiwayat, initialTotal, refreshKey }: RiwayatViewProps) {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [aksiFilter, setAksiFilter] = useState<string>('ALL');
  const [page, setPage] = useState(1);

  const [rows, setRows] = useState<RiwayatLog[]>(initialRiwayat.slice(0, PAGE_SIZE));
  const [total, setTotal] = useState<number>(initialTotal);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadPage = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchRiwayatPage({
        page,
        pageSize: PAGE_SIZE,
        aksi: aksiFilter,
        search: debouncedSearch,
      });
      setRows(data.items);
      setTotal(data.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat riwayat jejak audit.');
    } finally {
      setLoading(false);
    }
  }, [page, aksiFilter, debouncedSearch]);

  useEffect(() => {
    void loadPage();
  }, [loadPage, refreshKey]);

  async function handleExportAll() {
    setExporting(true);
    setError(null);
    try {
      const allLogs = await fetchAllRiwayatForExport();
      await exportAuditTrail(allLogs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengekspor riwayat jejak audit.');
    } finally {
      setExporting(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Jejak audit permanen yang tidak dapat diubah atau dihapus · Total {total.toLocaleString('id-ID')} entri tercatat
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">Riwayat Perubahan dan Rekonsiliasi</h1>
        </div>
        <button
          type="button"
          disabled={exporting || total === 0}
          onClick={() => void handleExportAll()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white rounded-lg cursor-pointer whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          {exporting ? 'Menyiapkan Excel...' : 'Ekspor Semua Excel'}
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nomor SP2D, petugas, nilai, atau catatan..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
          />
        </div>
        <select
          value={aksiFilter}
          onChange={(e) => {
            setAksiFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
        >
          <option value="ALL">Semua Aktivitas</option>
          {(Object.keys(AKSI_LABELS) as RiwayatAksi[]).map((k) => (
            <option key={k} value={k}>
              {AKSI_LABELS[k]}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
          {error}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 text-left font-semibold">Waktu</th>
                <th className="px-4 py-3 text-left font-semibold">Aktivitas</th>
                <th className="px-4 py-3 text-left font-semibold">Tingkat Pengisian</th>
                <th className="px-4 py-3 text-left font-semibold">Nomor SP2D</th>
                <th className="px-4 py-3 text-left font-semibold">Perubahan Data</th>
                <th className="px-4 py-3 text-left font-semibold">Petugas Pelaksana</th>
                <th className="px-4 py-3 text-left font-semibold">Catatan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    Memuat riwayat jejak audit...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    Belum ada catatan riwayat yang sesuai.
                  </td>
                </tr>
              ) : (
                rows.map((l) => {
                  const dt = formatDateTimeIndo(l.createdAt);
                  const roleLabel =
                    ROLE_LABELS[l.actorRole as UserRole] ||
                    (l.actorRole === 'sistem' ? 'Sistem Otomatis' : l.actorRole);
                  return (
                    <tr key={l.id} className={`hover:bg-slate-50 ${loading ? 'opacity-60' : ''}`}>
                      <td className="px-4 py-3 font-mono text-slate-500 whitespace-nowrap tabular-nums">{dt}</td>
                      <td className="px-4 py-3 font-semibold text-slate-900 whitespace-nowrap">
                        {AKSI_LABELS[l.aksi] || l.aksi}
                      </td>
                      <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                        {LEVEL_LABELS[l.levelPengisian] || l.levelPengisian}
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-700 whitespace-nowrap">{l.noSp2d || '-'}</td>
                      <td className="px-4 py-3 text-slate-700 max-w-[260px]">
                        {l.nilaiLama ? <span className="text-slate-400">{l.nilaiLama} → </span> : null}
                        <span className="font-medium text-slate-900">{l.nilaiBaru || '-'}</span>
                      </td>
                      <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                        {l.actorName} <span className="text-slate-400">({roleLabel})</span>
                      </td>
                      <td className="px-4 py-3 text-slate-600 max-w-[260px] break-words">{l.catatan || '-'}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
            <span className="tabular-nums">
              Menampilkan {(startIdx + 1).toLocaleString('id-ID')}–
              {Math.min(startIdx + rows.length, total).toLocaleString('id-ID')} dari {total.toLocaleString('id-ID')} entri · Halaman{' '}
              <strong>{safePage}</strong>/{totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 border border-slate-300 bg-white rounded-md font-medium hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                Sebelumnya
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages || loading}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1.5 border border-slate-300 bg-white rounded-md font-medium hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
              >
                Berikutnya
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
