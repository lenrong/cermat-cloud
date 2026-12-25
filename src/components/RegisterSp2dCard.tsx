import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { parseRegisterSp2dExcel } from '../lib/excelEngine';
import {
  deleteRegisterSp2d,
  fetchRegisterSp2d,
  importRegisterSp2dToDb,
  type RegisterSp2dResponse,
} from '../lib/apiService';
import type { RegisterMatchStatus } from '../types';

interface RegisterSp2dCardProps {
  tahun: number;
  isRealAdmin: boolean;
  onChanged?: () => Promise<void>;
}

const PAGE_SIZE = 50;

function formatRp(n: number): string {
  const rounded = Math.round(Number(n) || 0);
  const abs = Math.abs(rounded).toLocaleString('id-ID');
  return rounded < 0 ? `-Rp ${abs}` : `Rp ${abs}`;
}

export function RegisterSp2dCard({ tahun, isRealAdmin, onChanged }: RegisterSp2dCardProps) {
  const [data, setData] = useState<RegisterSp2dResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyUpload, setBusyUpload] = useState(false);
  const [busyDelete, setBusyDelete] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [skipExisting, setSkipExisting] = useState(false);
  const [status, setStatus] = useState<{ type: 'ok' | 'err' | 'info'; text: string } | null>(null);

  const [viewMode, setViewMode] = useState<'REGISTER' | 'UNMATCHED_REALISASI'>('REGISTER');
  const [matchFilter, setMatchFilter] = useState<'ALL' | RegisterMatchStatus>('ALL');
  const [jenisFilter, setJenisFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchRegisterSp2d(tahun);
      setData(res);
    } catch (err) {
      setStatus({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memuat data Register SP2D.',
      });
    } finally {
      setLoading(false);
    }
  }, [tahun]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    setPage(1);
  }, [viewMode, matchFilter, jenisFilter, search, tahun]);

  async function handleUpload(file: File | undefined) {
    if (!file) return;
    if (!/\.xlsx$/i.test(file.name)) {
      setStatus({ type: 'err', text: 'Berkas Register SP2D harus berformat .xlsx.' });
      return;
    }
    setBusyUpload(true);
    setStatus({ type: 'info', text: 'Membaca berkas Register SP2D Pencairan...' });
    try {
      const parsed = await parseRegisterSp2dExcel(file, tahun);
      const res = await importRegisterSp2dToDb(parsed.rows, skipExisting, (text) =>
        setStatus({ type: 'info', text }),
      );
      await loadData();
      if (onChanged) await onChanged();

      const jenisText = parsed.jenisSummary
        .map((j) => `${j.jenis}: ${j.count.toLocaleString('id-ID')}`)
        .join(', ');
      const dupText =
        parsed.skippedDuplicateCount > 0
          ? ` (${parsed.skippedDuplicateCount} duplikat di dalam berkas diabaikan).`
          : '';
      setStatus({
        type: 'ok',
        text: `Berhasil mengimpor Register SP2D (sheet "${parsed.sheetName}"): ${res.inserted.toLocaleString('id-ID')} baru, ${res.updated.toLocaleString('id-ID')} diperbarui, ${res.skipped.toLocaleString('id-ID')} dilewati. Rincian jenis: ${jenisText}. Total Bruto berkas: ${formatRp(parsed.totalBruto)}.${dupText}`,
      });
    } catch (err) {
      setStatus({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengimpor Register SP2D.',
      });
    } finally {
      setBusyUpload(false);
    }
  }

  async function handleDelete() {
    setBusyDelete(true);
    setStatus(null);
    try {
      const res = await deleteRegisterSp2d(tahun);
      setConfirmDelete(false);
      await loadData();
      if (onChanged) await onChanged();
      setStatus({
        type: 'ok',
        text: `${res.deleted.toLocaleString('id-ID')} baris Register SP2D TA ${tahun} berhasil dihapus. Data Realisasi, DPA, dan Berita Acara tetap utuh.`,
      });
    } catch (err) {
      setStatus({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menghapus Register SP2D.',
      });
    } finally {
      setBusyDelete(false);
    }
  }

  const jenisOptions = useMemo(() => {
    const set = new Set<string>();
    for (const item of data?.items || []) set.add(item.jenisSp2d);
    for (const u of data?.unmatchedRealisasiSp2d || []) set.add(u.jenisSp2d);
    return Array.from(set).sort();
  }, [data]);

  const filteredRegister = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.items || []).filter((item) => {
      if (matchFilter !== 'ALL' && item.matchStatus !== matchFilter) return false;
      if (jenisFilter !== 'ALL' && item.jenisSp2d !== jenisFilter) return false;
      if (q) {
        const hay = `${item.noSp2d} ${item.unitSkpd} ${item.kodeOpd} ${item.keterangan} ${item.namaPenerima}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, matchFilter, jenisFilter, search]);

  const filteredUnmatched = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.unmatchedRealisasiSp2d || []).filter((item) => {
      if (jenisFilter !== 'ALL' && item.jenisSp2d !== jenisFilter) return false;
      if (q) {
        const hay = `${item.noSp2d} ${item.namaOpd} ${item.kodeOpd} ${item.bulan}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, jenisFilter, search]);

  const activeListLength =
    viewMode === 'REGISTER' ? filteredRegister.length : filteredUnmatched.length;
  const totalPages = Math.max(1, Math.ceil(activeListLength / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRegister = filteredRegister.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const pageUnmatched = filteredUnmatched.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const summary = data?.summary;

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-3xl">
          <h2 className="text-base font-semibold text-slate-900">
            3. Upload Register SP2D Pencairan (SIPD) &amp; Uji Pencocokan Realisasi
          </h2>
          <p className="text-xs text-slate-600 mt-1 leading-relaxed">
            Mendukung kolom standar SIPD: <b>Tanggal SP2D Pembuatan</b>, <b>Tanggal SP2D Pencairan</b>,{' '}
            <b>Nomor SP2D</b>, <b>Unit SKPD</b>, <b>Nama Penerima</b>, <b>Keterangan</b>,{' '}
            <b>Jenis SP2D</b>, dan <b>Bruto</b>. Sistem otomatis membandingkan nilai Bruto Register
            terhadap total rincian Realisasi per Nomor SP2D untuk menguji kecocokan LS, GU, UP, dan TU.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium rounded-lg cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Segarkan
          </button>

          {isRealAdmin && (summary?.totalSp2d || 0) > 0 && (
            confirmDelete ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busyDelete}
                  onClick={() => void handleDelete()}
                  className="px-3 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-50"
                >
                  {busyDelete ? 'Menghapus...' : `Ya, Hapus TA ${tahun}`}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="px-3 py-2 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-lg cursor-pointer"
                >
                  Batal
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold rounded-lg cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Hapus Register TA {tahun}
              </button>
            )
          )}
        </div>
      </div>

      {/* Upload Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
        <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={skipExisting}
            onChange={(e) => setSkipExisting(e.target.checked)}
            className="mt-0.5 rounded border-slate-300"
          />
          <span>
            <b>Lewati Nomor SP2D yang sudah ada</b> (jika dimatikan, data Register dengan Nomor SP2D yang sama akan diperbarui).
          </span>
        </label>

        <label className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-indigo-700 hover:bg-indigo-800 text-white text-sm font-medium rounded-lg cursor-pointer transition-colors shrink-0">
          <Upload className="w-4 h-4" />
          <span>{busyUpload ? 'Memproses Register...' : 'Upload Register SP2D (.xlsx)'}</span>
          <input
            type="file"
            accept=".xlsx"
            hidden
            disabled={busyUpload}
            onChange={(e) => {
              void handleUpload(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
      </div>

      {status && (
        <div
          className={`flex items-start gap-2 text-xs px-3 py-2.5 rounded-lg border leading-relaxed ${
            status.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : status.type === 'err'
                ? 'bg-red-50 border-red-200 text-red-700'
                : 'bg-slate-50 border-slate-200 text-slate-700'
          }`}
        >
          {status.type === 'ok' ? (
            <Check className="w-4 h-4 shrink-0 mt-0.5" />
          ) : status.type === 'err' ? (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          ) : null}
          <span>{status.text}</span>
        </div>
      )}

      {/* Summary & Comparison Results */}
      {summary && summary.totalSp2d > 0 ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Total Register SP2D ({tahun})</div>
              <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                {summary.totalSp2d.toLocaleString('id-ID')}
              </div>
              <div className="text-[11px] font-mono text-slate-600 tabular-nums mt-0.5 truncate">
                {formatRp(summary.totalBruto)}
              </div>
            </div>

            <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3.5">
              <div className="text-[11px] font-medium text-emerald-700">Klop (Bruto = Realisasi)</div>
              <div className="text-lg font-bold text-emerald-800 tabular-nums mt-0.5">
                {summary.klopCount.toLocaleString('id-ID')}
              </div>
              <div className="text-[11px] text-emerald-700 mt-0.5">
                {summary.totalSp2d > 0
                  ? `${((summary.klopCount / summary.totalSp2d) * 100).toFixed(1)}% dari Register`
                  : '-'}
              </div>
            </div>

            <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3.5">
              <div className="text-[11px] font-medium text-amber-800">Selisih Nilai</div>
              <div className="text-lg font-bold text-amber-900 tabular-nums mt-0.5">
                {summary.selisihCount.toLocaleString('id-ID')}
              </div>
              <div className="text-[11px] text-amber-800 mt-0.5">
                Perlu cek bruto/netto atau TBP
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-3.5">
              <div className="text-[11px] font-medium text-slate-500">Belum Ada Rincian Realisasi</div>
              <div className="text-lg font-bold text-slate-800 tabular-nums mt-0.5">
                {summary.belumRealisasiCount.toLocaleString('id-ID')}
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                Termasuk UP / belum terunggah
              </div>
            </div>
          </div>

          {/* Breakdown per Jenis SP2D */}
          {summary.byJenis.length > 0 && (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Jenis SP2D</th>
                    <th className="px-3 py-2 font-semibold text-right">Jumlah SP2D</th>
                    <th className="px-3 py-2 font-semibold text-right">Total Bruto Register</th>
                    <th className="px-3 py-2 font-semibold text-right text-emerald-700">Klop</th>
                    <th className="px-3 py-2 font-semibold text-right text-amber-700">Selisih</th>
                    <th className="px-3 py-2 font-semibold text-right text-slate-600">Belum Ada Realisasi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {summary.byJenis.map((row) => (
                    <tr key={row.jenis} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-semibold text-slate-900">{row.jenis}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {row.totalSp2d.toLocaleString('id-ID')}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {formatRp(row.totalBruto)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                        {row.klopCount.toLocaleString('id-ID')}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-amber-700 font-semibold">
                        {row.selisihCount.toLocaleString('id-ID')}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">
                        {row.belumRealisasiCount.toLocaleString('id-ID')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Filter & View Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200 text-xs">
              <button
                type="button"
                onClick={() => setViewMode('REGISTER')}
                className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer transition-colors ${
                  viewMode === 'REGISTER' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Data Register ({summary.totalSp2d.toLocaleString('id-ID')})
              </button>
              <button
                type="button"
                onClick={() => setViewMode('UNMATCHED_REALISASI')}
                className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer transition-colors ${
                  viewMode === 'UNMATCHED_REALISASI'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Realisasi Tanpa Register ({(data?.unmatchedRealisasiSp2d.length || 0).toLocaleString('id-ID')})
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari No. SP2D, SKPD, ket..."
                  className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:border-indigo-600 w-52"
                />
              </div>

              <select
                value={jenisFilter}
                onChange={(e) => setJenisFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="ALL">Semua Jenis</option>
                {jenisOptions.map((j) => (
                  <option key={j} value={j}>
                    {j}
                  </option>
                ))}
              </select>

              {viewMode === 'REGISTER' && (
                <select
                  value={matchFilter}
                  onChange={(e) => setMatchFilter(e.target.value as 'ALL' | RegisterMatchStatus)}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  <option value="ALL">Semua Status</option>
                  <option value="KLOP">Klop</option>
                  <option value="SELISIH">Selisih</option>
                  <option value="BELUM_ADA_REALISASI">Belum Ada Realisasi</option>
                </select>
              )}
            </div>
          </div>

          {/* Detail Table */}
          {viewMode === 'REGISTER' ? (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Nomor SP2D</th>
                    <th className="px-3 py-2 font-semibold">Tgl. Cair</th>
                    <th className="px-3 py-2 font-semibold">Jenis</th>
                    <th className="px-3 py-2 font-semibold">Unit SKPD &amp; Keterangan</th>
                    <th className="px-3 py-2 font-semibold text-right">Bruto Register</th>
                    <th className="px-3 py-2 font-semibold text-right">Total Realisasi</th>
                    <th className="px-3 py-2 font-semibold text-right">Selisih</th>
                    <th className="px-3 py-2 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pageRegister.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                        Tidak ada baris Register SP2D yang cocok dengan filter.
                      </td>
                    </tr>
                  ) : (
                    pageRegister.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50 align-top">
                        <td className="px-3 py-2.5 font-mono text-[11px] text-slate-900 whitespace-nowrap">
                          {item.noSp2d}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">
                          {item.tanggalPencairan || item.tanggalPembuatan || '-'}
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-slate-800 whitespace-nowrap">
                          {item.jenisSp2d}
                        </td>
                        <td className="px-3 py-2.5 min-w-[240px] max-w-[360px]">
                          <div className="font-medium text-slate-900 truncate" title={item.unitSkpd}>
                            {item.unitSkpd || item.kodeOpd || '-'}
                          </div>
                          <div className="text-[11px] text-slate-500 line-clamp-2 mt-0.5" title={item.keterangan}>
                            {item.keterangan || '-'}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-slate-900">
                          {formatRp(item.bruto)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="text-slate-900">{formatRp(item.realisasiTotal)}</div>
                          <div className="text-[10px] text-slate-500">
                            {item.realisasiCount.toLocaleString('id-ID')} baris
                          </div>
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap font-medium ${
                            Math.abs(item.selisih) < 1
                              ? 'text-emerald-700'
                              : item.realisasiCount === 0
                                ? 'text-slate-400'
                                : 'text-amber-700'
                          }`}
                        >
                          {item.realisasiCount === 0 ? '-' : formatRp(item.selisih)}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {item.matchStatus === 'KLOP' ? (
                            <span className="text-[11px] font-semibold text-emerald-700">Klop</span>
                          ) : item.matchStatus === 'SELISIH' ? (
                            <span className="text-[11px] font-semibold text-amber-700">Selisih</span>
                          ) : (
                            <span className="text-[11px] font-medium text-slate-500">Belum Ada Realisasi</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 font-semibold">Nomor SP2D (di Realisasi)</th>
                    <th className="px-3 py-2 font-semibold">Bulan / Tgl.</th>
                    <th className="px-3 py-2 font-semibold">Jenis</th>
                    <th className="px-3 py-2 font-semibold">Perangkat Daerah</th>
                    <th className="px-3 py-2 font-semibold text-right">Baris</th>
                    <th className="px-3 py-2 font-semibold text-right">Total Nilai</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pageUnmatched.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-emerald-700 font-medium">
                        Semua Nomor SP2D pada data Realisasi ditemukan di dalam Register SP2D.
                      </td>
                    </tr>
                  ) : (
                    pageUnmatched.map((u) => (
                      <tr key={u.noSp2d} className="hover:bg-slate-50">
                        <td className="px-3 py-2.5 font-mono text-[11px] text-slate-900 whitespace-nowrap">
                          {u.noSp2d}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">
                          {u.bulan} {u.tanggalSp2d ? `(${u.tanggalSp2d})` : ''}
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-slate-800 whitespace-nowrap">
                          {u.jenisSp2d}
                        </td>
                        <td className="px-3 py-2.5 text-slate-700">
                          {u.namaOpd || u.kodeOpd || '-'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {u.barisCount.toLocaleString('id-ID')}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-slate-900">
                          {formatRp(u.totalNilai)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span className="tabular-nums">
                Menampilkan {((safePage - 1) * PAGE_SIZE + 1).toLocaleString('id-ID')}–
                {Math.min(safePage * PAGE_SIZE, activeListLength).toLocaleString('id-ID')} dari{' '}
                {activeListLength.toLocaleString('id-ID')} SP2D
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Sebelumnya
                </button>
                <span className="px-2 font-mono tabular-nums">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                >
                  Berikutnya
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center py-8 px-4 rounded-xl border border-dashed border-slate-300 text-center">
          <FileSpreadsheet className="w-8 h-8 text-slate-400 mb-2" />
          <div className="text-sm font-medium text-slate-700">
            {loading ? 'Memuat Register SP2D...' : `Belum ada Register SP2D Pencairan untuk TA ${tahun}`}
          </div>
          <div className="text-xs text-slate-500 mt-1 max-w-md">
            Unggah berkas Excel Register SP2D dari SIPD untuk langsung menguji pencocokan Nomor SP2D
            dan nilai Bruto terhadap data Realisasi yang tersimpan.
          </div>
        </div>
      )}
    </div>
  );
}
