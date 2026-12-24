import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { AKSI_LABELS, ROLE_LABELS, type RiwayatAksi, type RiwayatLog, type UserRole } from '../types';
import { formatDateTimeIndo } from '../lib/reconcile';

const LEVEL_LABELS: Record<string, string> = {
  SP2D: 'Surat Perintah Pencairan Dana (SP2D)',
  SUB_KEGIATAN: 'Sub Kegiatan',
  REKENING: 'Rekening / Akun',
  SISTEM: 'Sistem',
};

interface RiwayatViewProps {
  riwayat: RiwayatLog[];
}

export function RiwayatView({ riwayat }: RiwayatViewProps) {
  const [search, setSearch] = useState('');
  const [aksiFilter, setAksiFilter] = useState<string>('ALL');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return riwayat.filter((l) => {
      if (aksiFilter !== 'ALL' && l.aksi !== aksiFilter) return false;
      if (q) {
        const hay = `${l.noSp2d} ${l.kodeOpd} ${l.nilaiLama} ${l.nilaiBaru} ${l.actorName} ${l.catatan}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [riwayat, search, aksiFilter]);

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs font-medium text-slate-500">
          Jejak audit permanen yang tidak dapat diubah atau dihapus
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">Riwayat Perubahan dan Rekonsiliasi</h1>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nomor SP2D, petugas, atau catatan..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
          />
        </div>
        <select
          value={aksiFilter}
          onChange={(e) => setAksiFilter(e.target.value)}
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
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    Belum ada catatan riwayat yang sesuai.
                  </td>
                </tr>
              ) : (
                filtered.map((l) => {
                  const dt = formatDateTimeIndo(l.createdAt);
                  const roleLabel =
                    ROLE_LABELS[l.actorRole as UserRole] ||
                    (l.actorRole === 'sistem' ? 'Sistem Otomatis' : l.actorRole);
                  return (
                    <tr key={l.id} className="hover:bg-slate-50">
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
      </div>
    </div>
  );
}
