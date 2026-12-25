import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Database,
  Download,
  Search,
  Layers,
  BarChart3,
} from 'lucide-react';
import {
  MONTHS,
  ROLE_LABELS,
  STATUS_LABELS,
  type ActiveTab,
  type DpaItem,
  type RealisasiItem,
  type UserProfile,
} from '../types';
import { formatCompactRupiah, formatRupiah } from '../lib/reconcile';
import { buildSumberDanaMultiVersiSummary, exportRekapSumberDanaSemuaVersi } from '../lib/excelEngine';

interface DashboardViewProps {
  profile: UserProfile;
  realisasi: RealisasiItem[];
  dpaItems: DpaItem[];
  loading: boolean;
  onNavigate: (tab: ActiveTab) => void;
  onSeedSample: () => Promise<void>;
  seeding: boolean;
}

const DPA_PAGE_SIZE = 50;

export function DashboardView({
  profile,
  realisasi,
  dpaItems,
  loading,
  onNavigate,
  onSeedSample,
  seeding,
}: DashboardViewProps) {
  const [viewMode, setViewMode] = useState<'SUMMARY' | 'DPA'>('SUMMARY');
  const [tahunFilter, setTahunFilter] = useState<string>('ALL');
  const [sdBulan, setSdBulan] = useState<string>('ALL');
  const [sdSearch, setSdSearch] = useState<string>('');
  const [exportingSd, setExportingSd] = useState(false);

  // Penelusuran Data DPA state
  const [dpaSearch, setDpaSearch] = useState('');
  const [dpaOpdFilter, setDpaOpdFilter] = useState('ALL');
  const [dpaSumberFilter, setDpaSumberFilter] = useState('ALL');
  const [dpaPage, setDpaPage] = useState(1);

  const tahunOptions = useMemo(() => {
    const set = new Set<number>();
    for (const r of realisasi) if (r.tahun) set.add(r.tahun);
    for (const d of dpaItems) if (d.tahun) set.add(d.tahun);
    return Array.from(set).sort((a, b) => b - a);
  }, [realisasi, dpaItems]);

  const scopedRealisasi = useMemo(
    () => (tahunFilter === 'ALL' ? realisasi : realisasi.filter((r) => String(r.tahun) === tahunFilter)),
    [realisasi, tahunFilter],
  );

  const scopedDpa = useMemo(
    () => (tahunFilter === 'ALL' ? dpaItems : dpaItems.filter((d) => String(d.tahun) === tahunFilter)),
    [dpaItems, tahunFilter],
  );

  useEffect(() => {
    if (tahunFilter !== 'ALL' && !tahunOptions.some((y) => String(y) === tahunFilter)) {
      setTahunFilter('ALL');
    }
  }, [tahunOptions, tahunFilter]);

  useEffect(() => {
    setDpaPage(1);
  }, [tahunFilter, dpaSearch, dpaOpdFilter, dpaSumberFilter]);

  const stats = useMemo(() => {
    const total = scopedRealisasi.length;
    const totalNilai = scopedRealisasi.reduce((s, r) => s + r.nilaiRealisasi, 0);
    const opdFilled = scopedRealisasi.filter((r) => !!r.sumberDanaOpd).length;
    const perbendFilled = scopedRealisasi.filter((r) => !!r.sumberDanaPerbend).length;
    const kasdaFilled = scopedRealisasi.filter((r) => !!r.sumberDanaKasda).length;
    const finalAuto = scopedRealisasi.filter((r) => r.statusRekon === 'FINAL_OTOMATIS').length;
    const finalRekon = scopedRealisasi.filter((r) => r.statusRekon === 'FINAL_REKON').length;
    const perluRekon = scopedRealisasi.filter((r) => r.statusRekon === 'PERLU_REKON').length;
    const menunggu = scopedRealisasi.filter((r) => r.statusRekon === 'MENUNGGU').length;
    const lockedCount = scopedRealisasi.filter((r) => r.isLocked).length;
    const sp2dSet = new Set(scopedRealisasi.map((r) => r.noSp2d));
    return {
      total,
      sp2dCount: sp2dSet.size,
      totalNilai,
      opdFilled,
      perbendFilled,
      kasdaFilled,
      finalAuto,
      finalRekon,
      finalTotal: finalAuto + finalRekon,
      perluRekon,
      menunggu,
      lockedCount,
    };
  }, [scopedRealisasi]);

  const opdBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { namaOpd: string; total: number; nilai: number; opd: number; perbend: number; kasda: number; perluRekon: number; final: number }
    >();
    for (const r of scopedRealisasi) {
      const cur = map.get(r.kodeOpd) || {
        namaOpd: r.namaOpd,
        total: 0,
        nilai: 0,
        opd: 0,
        perbend: 0,
        kasda: 0,
        perluRekon: 0,
        final: 0,
      };
      cur.total++;
      cur.nilai += r.nilaiRealisasi;
      if (r.sumberDanaOpd) cur.opd++;
      if (r.sumberDanaPerbend) cur.perbend++;
      if (r.sumberDanaKasda) cur.kasda++;
      if (r.statusRekon === 'PERLU_REKON') cur.perluRekon++;
      if (r.statusRekon === 'FINAL_OTOMATIS' || r.statusRekon === 'FINAL_REKON') cur.final++;
      map.set(r.kodeOpd, cur);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [scopedRealisasi]);

  const monthBreakdown = useMemo(() => {
    return MONTHS.map((m) => {
      const items = scopedRealisasi.filter((r) => r.bulan === m);
      return {
        bulan: m,
        total: items.length,
        nilai: items.reduce((s, r) => s + r.nilaiRealisasi, 0),
        final: items.filter((r) => r.statusRekon === 'FINAL_OTOMATIS' || r.statusRekon === 'FINAL_REKON').length,
        perluRekon: items.filter((r) => r.statusRekon === 'PERLU_REKON').length,
        menunggu: items.filter((r) => r.statusRekon === 'MENUNGGU').length,
      };
    }).filter((m) => m.total > 0);
  }, [scopedRealisasi]);

  const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0);

  const sdFilteredRealisasi = useMemo(
    () => (sdBulan === 'ALL' ? scopedRealisasi : scopedRealisasi.filter((r) => r.bulan === sdBulan)),
    [scopedRealisasi, sdBulan],
  );

  const sourceVersionSummary = useMemo(
    () => buildSumberDanaMultiVersiSummary(sdFilteredRealisasi, scopedDpa),
    [sdFilteredRealisasi, scopedDpa],
  );

  const overBudgetRows = useMemo(
    () => sourceVersionSummary.filter((s) => s.melebihiPagu),
    [sourceVersionSummary],
  );

  const filteredSourceRows = useMemo(() => {
    const q = sdSearch.trim().toLowerCase();
    if (!q) return sourceVersionSummary;
    return sourceVersionSummary.filter((s) => s.sumberDana.toLowerCase().includes(q));
  }, [sourceVersionSummary, sdSearch]);

  const sourceTotals = useMemo(() => {
    return filteredSourceRows.reduce(
      (acc, s) => ({
        paguDpa: acc.paguDpa + s.paguDpa,
        opdCount: acc.opdCount + s.opdCount,
        opdNilai: acc.opdNilai + s.opdNilai,
        perbendCount: acc.perbendCount + s.perbendCount,
        perbendNilai: acc.perbendNilai + s.perbendNilai,
        kasdaCount: acc.kasdaCount + s.kasdaCount,
        kasdaNilai: acc.kasdaNilai + s.kasdaNilai,
        finalCount: acc.finalCount + s.finalCount,
        finalNilai: acc.finalNilai + s.finalNilai,
      }),
      {
        paguDpa: 0,
        opdCount: 0,
        opdNilai: 0,
        perbendCount: 0,
        perbendNilai: 0,
        kasdaCount: 0,
        kasdaNilai: 0,
        finalCount: 0,
        finalNilai: 0,
      },
    );
  }, [filteredSourceRows]);

  const dpaOpdOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of scopedDpa) {
      if (d.kodeOpd && !map.has(d.kodeOpd)) map.set(d.kodeOpd, d.namaOpd || d.kodeOpd);
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [scopedDpa]);

  const dpaSumberOptions = useMemo(() => {
    const set = new Set<string>();
    for (const d of scopedDpa) if (d.sumberDana) set.add(d.sumberDana);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [scopedDpa]);

  const filteredDpaRows = useMemo(() => {
    const q = dpaSearch.trim().toLowerCase();
    return scopedDpa.filter((d) => {
      if (dpaOpdFilter !== 'ALL' && d.kodeOpd !== dpaOpdFilter) return false;
      if (dpaSumberFilter !== 'ALL' && d.sumberDana !== dpaSumberFilter) return false;
      if (q) {
        const hay = `${d.kodeOpd} ${d.namaOpd} ${d.kodeSubKeg} ${d.namaSubKeg} ${d.kodeAkun} ${d.namaAkun} ${d.sumberDana}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedDpa, dpaOpdFilter, dpaSumberFilter, dpaSearch]);

  const filteredDpaTotalPagu = useMemo(
    () => filteredDpaRows.reduce((sum, d) => sum + (Number(d.pagu) || 0), 0),
    [filteredDpaRows],
  );

  const dpaTotalPages = Math.max(1, Math.ceil(filteredDpaRows.length / DPA_PAGE_SIZE));
  const safeDpaPage = Math.min(dpaPage, dpaTotalPages);
  const dpaStartIdx = (safeDpaPage - 1) * DPA_PAGE_SIZE;
  const pagedDpaRows = useMemo(
    () => filteredDpaRows.slice(dpaStartIdx, dpaStartIdx + DPA_PAGE_SIZE),
    [filteredDpaRows, dpaStartIdx],
  );

  async function handleExportSourceSummary() {
    setExportingSd(true);
    try {
      const yearPart = tahunFilter === 'ALL' ? '' : `_${tahunFilter}`;
      const label =
        sdBulan === 'ALL'
          ? `Rekap_Sumber_Dana_Semua_Versi${yearPart}`
          : `Rekap_Sumber_Dana_${sdBulan}${yearPart}`;
      await exportRekapSumberDanaSemuaVersi(sdFilteredRealisasi, scopedDpa, label);
    } finally {
      setExportingSd(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (!realisasi.length && !dpaItems.length) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-2xl mx-auto mt-6 space-y-4">
        <Database className="w-8 h-8 text-slate-400 mx-auto" />
        <h2 className="text-lg font-semibold text-slate-900">Belum Ada Data Realisasi</h2>
        <p className="text-sm text-slate-600 leading-relaxed">
          {profile.role === 'admin'
            ? 'Mulai dengan mengimpor berkas Rekapitulasi Sumber Dana (DPA) dan Laporan Realisasi SP2D per bulan, atau muat data contoh untuk meninjau alur empat versi dan rekonsiliasi.'
            : profile.role === 'opd'
              ? `Belum ada data realisasi untuk ${profile.namaOpd || profile.kodeOpd}. Hubungi Administrator Sistem untuk mengimpor data.`
              : 'Belum ada data realisasi yang diimpor oleh Administrator Sistem.'}
        </p>
        {profile.role === 'admin' && (
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('impor')}
              className="inline-flex items-center gap-2 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              Impor DPA & Realisasi
            </button>
            <button
              type="button"
              onClick={onSeedSample}
              disabled={seeding}
              className="inline-flex items-center gap-2 px-4 py-2 border border-slate-300 hover:bg-slate-50 text-slate-800 text-sm font-medium rounded-lg transition-colors cursor-pointer disabled:opacity-60"
            >
              {seeding ? 'Memuat Contoh...' : 'Muat Data Contoh APBD'}
            </button>
          </div>
        )}
      </div>
    );
  }

  const totSisaPagu = sourceTotals.paguDpa - sourceTotals.finalNilai;
  const totSerapanPct =
    sourceTotals.paguDpa > 0 ? ((sourceTotals.finalNilai / sourceTotals.paguDpa) * 100).toFixed(1) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Dasbor {ROLE_LABELS[profile.role]}
            {profile.role === 'opd' && profile.namaOpd ? ` · ${profile.namaOpd}` : ''}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
            {viewMode === 'SUMMARY' ? 'Ringkasan Sumber Dana Realisasi SP2D' : 'Penelusuran Data DPA Pembanding'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {tahunOptions.length > 1 && (
            <select
              value={tahunFilter}
              onChange={(e) => setTahunFilter(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
            >
              <option value="ALL">Semua Tahun Anggaran</option>
              {tahunOptions.map((y) => (
                <option key={y} value={String(y)}>
                  Tahun Anggaran {y}
                </option>
              ))}
            </select>
          )}

          <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('SUMMARY')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'SUMMARY' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              Ringkasan Rekonsiliasi
            </button>
            <button
              type="button"
              onClick={() => setViewMode('DPA')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                viewMode === 'DPA' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Penelusuran Data DPA ({scopedDpa.length.toLocaleString('id-ID')})
            </button>
          </div>
        </div>
      </div>

      {viewMode === 'DPA' ? (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[230px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={dpaSearch}
                onChange={(e) => setDpaSearch(e.target.value)}
                placeholder="Cari sub kegiatan, akun/rekening, atau sumber dana..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>

            {profile.role !== 'opd' && (
              <select
                value={dpaOpdFilter}
                onChange={(e) => setDpaOpdFilter(e.target.value)}
                className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg max-w-[260px]"
              >
                <option value="ALL">Semua Perangkat Daerah</option>
                {dpaOpdOptions.map(([kode, nama]) => (
                  <option key={kode} value={kode}>
                    {kode} — {nama}
                  </option>
                ))}
              </select>
            )}

            <select
              value={dpaSumberFilter}
              onChange={(e) => setDpaSumberFilter(e.target.value)}
              className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg max-w-[240px]"
            >
              <option value="ALL">Semua Sumber Dana DPA</option>
              {dpaSumberOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <div className="ml-auto text-xs text-slate-600 tabular-nums">
              {filteredDpaRows.length.toLocaleString('id-ID')} baris DPA · Total Pagu:{' '}
              <strong className="font-mono text-slate-900">{formatRupiah(filteredDpaTotalPagu)}</strong>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 text-left font-semibold">Perangkat Daerah</th>
                    <th className="px-4 py-3 text-left font-semibold">Sub Kegiatan</th>
                    <th className="px-4 py-3 text-left font-semibold">Akun / Rekening</th>
                    <th className="px-4 py-3 text-left font-semibold">Sumber Dana DPA</th>
                    <th className="px-3 py-3 text-center font-semibold">Tahun</th>
                    <th className="px-4 py-3 text-right font-semibold">Pagu DPA</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagedDpaRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-6 py-10 text-center text-slate-500">
                        Tidak ada baris DPA yang sesuai dengan filter pencarian.
                      </td>
                    </tr>
                  ) : (
                    pagedDpaRows.map((d) => (
                      <tr key={d.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 text-slate-800 max-w-[220px]">
                          <div className="font-mono text-[11px] text-slate-500">{d.kodeOpd}</div>
                          <div className="truncate font-medium">{d.namaOpd || '-'}</div>
                        </td>
                        <td className="px-4 py-2.5 text-slate-700 max-w-[260px]">
                          <div className="font-mono text-[11px] text-slate-500">{d.kodeSubKeg}</div>
                          <div className="line-clamp-2">{d.namaSubKeg || '-'}</div>
                        </td>
                        <td className="px-4 py-2.5 text-slate-700 max-w-[240px]">
                          <div className="font-mono text-[11px] text-slate-500">{d.kodeAkun}</div>
                          <div className="line-clamp-2">{d.namaAkun || '-'}</div>
                        </td>
                        <td className="px-4 py-2.5 font-medium text-blue-800">{d.sumberDana}</td>
                        <td className="px-3 py-2.5 text-center font-mono text-slate-600">{d.tahun}</td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                          {formatRupiah(Number(d.pagu) || 0)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {dpaTotalPages > 1 && (
              <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
                <span className="tabular-nums">
                  Menampilkan {(dpaStartIdx + 1).toLocaleString('id-ID')}–
                  {Math.min(dpaStartIdx + DPA_PAGE_SIZE, filteredDpaRows.length).toLocaleString('id-ID')} dari{' '}
                  {filteredDpaRows.length.toLocaleString('id-ID')} baris DPA · Halaman <strong>{safeDpaPage}</strong>/{dpaTotalPages}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safeDpaPage <= 1}
                    onClick={() => setDpaPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1.5 border border-slate-300 bg-white rounded-md font-medium hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  >
                    Sebelumnya
                  </button>
                  <button
                    type="button"
                    disabled={safeDpaPage >= dpaTotalPages}
                    onClick={() => setDpaPage((p) => Math.min(dpaTotalPages, p + 1))}
                    className="px-3 py-1.5 border border-slate-300 bg-white rounded-md font-medium hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                  >
                    Berikutnya
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-center justify-end gap-2 text-xs text-slate-500 -mt-3">
            <span className="tabular-nums">{scopedDpa.length.toLocaleString('id-ID')} baris DPA pembanding</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{stats.lockedCount} baris terkunci</span>
          </div>

          {/* Primary KPI Strip */}
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Total Realisasi</div>
              <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1.5">
                {formatCompactRupiah(stats.totalNilai)}
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                {stats.sp2dCount} SP2D · {stats.total} baris rekening
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Sudah Final
              </div>
              <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1.5">
                {stats.finalTotal}
                <span className="text-sm font-normal text-slate-500 ml-1.5">({pct(stats.finalTotal, stats.total)}%)</span>
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                {stats.finalAuto} otomatis · {stats.finalRekon} melalui rekonsiliasi
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-red-700">
                <AlertTriangle className="w-3.5 h-3.5" />
                Perlu Rekonsiliasi
              </div>
              <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1.5">
                {stats.perluRekon}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                Perbedaan antarperan · wajib disepakati tiga pihak
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-amber-700">
                <Clock className="w-3.5 h-3.5" />
                Menunggu Pengisian
              </div>
              <div className="text-2xl font-bold text-slate-900 font-mono tabular-nums mt-1.5">
                {stats.menunggu}
              </div>
              <div className="text-xs text-slate-500 mt-1 tabular-nums">
                Perangkat Daerah {stats.opdFilled}/{stats.total} · Perbendaharaan {stats.perbendFilled}/{stats.total} · Kas Daerah {stats.kasdaFilled}/{stats.total}
              </div>
            </div>
          </div>

          {/* Role Completion Progress */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-slate-900">Progres Pengisian per Versi Sumber Dana</h2>
              <div className="flex items-center gap-3">
                {profile.role !== 'admin' && (
                  <button
                    type="button"
                    onClick={() => onNavigate('pengisian')}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-800 cursor-pointer"
                  >
                    Buka Pengisian Sumber Dana
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
                {(profile.role === 'admin' || profile.role === 'perbend' || profile.role === 'kasda') && stats.perluRekon > 0 && (
                  <button
                    type="button"
                    onClick={() => onNavigate('rekonsiliasi')}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 hover:text-red-800 cursor-pointer"
                  >
                    Tindak Lanjut {stats.perluRekon} Selisih
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {[
                { label: 'Versi Perangkat Daerah', count: stats.opdFilled, color: 'bg-slate-800' },
                { label: 'Versi Perbendaharaan', count: stats.perbendFilled, color: 'bg-blue-700' },
                { label: 'Versi Kas Daerah', count: stats.kasdaFilled, color: 'bg-indigo-700' },
                { label: 'Keputusan Final', count: stats.finalTotal, color: 'bg-emerald-700' },
              ].map((item) => {
                const p = pct(item.count, stats.total);
                return (
                  <div key={item.label} className="space-y-2">
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-700">{item.label}</span>
                      <span className="font-mono tabular-nums text-slate-900 font-semibold">{p}%</span>
                    </div>
                    <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${item.color} transition-all duration-300`}
                        style={{ width: `${p}%` }}
                      />
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums">
                      {item.count} dari {stats.total} baris
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {overBudgetRows.length > 0 && (
            <div className="flex items-start gap-2.5 px-4 py-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <div>
                <strong>Peringatan Realisasi Melebihi Pagu DPA:</strong> Terdapat{' '}
                <strong>{overBudgetRows.length} sumber dana</strong> dengan total Keputusan Final melebihi Pagu DPA (
                {overBudgetRows
                  .slice(0, 3)
                  .map((r) => r.sumberDana)
                  .join(', ')}
                {overBudgetRows.length > 3 ? `, dan ${overBudgetRows.length - 3} lainnya` : ''}).
              </div>
            </div>
          )}

          {/* Rekap Realisasi per Sumber Dana (Semua Versi) */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Realisasi per Sumber Dana (Seluruh Versi)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  Perbandingan Pagu DPA, Versi Perangkat Daerah, Versi Perbendaharaan, Versi Kas Daerah, Keputusan Final, serta Sisa Pagu · {filteredSourceRows.length} sumber dana
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={sdSearch}
                    onChange={(e) => setSdSearch(e.target.value)}
                    placeholder="Cari sumber dana..."
                    className="pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg w-44 focus:outline-none focus:border-blue-600"
                  />
                </div>
                <select
                  value={sdBulan}
                  onChange={(e) => setSdBulan(e.target.value)}
                  className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
                >
                  <option value="ALL">Semua Bulan</option>
                  {MONTHS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={exportingSd || (sdFilteredRealisasi.length === 0 && scopedDpa.length === 0)}
                  onClick={() => void handleExportSourceSummary()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  {exportingSd ? 'Mengekspor...' : 'Ekspor Excel'}
                </button>
              </div>
            </div>

            <div className="overflow-auto max-h-[440px]">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0 z-10">
                  <tr>
                    <th className="px-6 py-3 text-left font-semibold min-w-[210px]">Sumber Dana</th>
                    <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">Pagu DPA</th>
                    <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">Versi Perangkat Daerah</th>
                    <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">Versi Perbendaharaan</th>
                    <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">Versi Kas Daerah</th>
                    <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">Keputusan Final</th>
                    <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">Sisa Pagu</th>
                    <th className="px-6 py-3 text-right font-semibold whitespace-nowrap">Serapan (%)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredSourceRows.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-6 py-8 text-center text-slate-500">
                        Tidak ada sumber dana yang sesuai filter.
                      </td>
                    </tr>
                  ) : (
                    filteredSourceRows.map((s) => {
                      const isUnassigned = s.sumberDana === '(Belum Diisi)';
                      const over = s.melebihiPagu;
                      return (
                        <tr
                          key={s.sumberDana}
                          className={`hover:bg-slate-50 ${
                            over ? 'bg-red-50/40' : isUnassigned ? 'bg-slate-50/60' : ''
                          }`}
                        >
                          <td className={`px-6 py-2.5 ${isUnassigned ? 'italic text-slate-500' : 'font-medium text-slate-900'}`}>
                            <div>{s.sumberDana}</div>
                            {over && (
                              <div className="text-[10px] font-semibold text-red-700 mt-0.5">Melebihi Pagu DPA</div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                            {s.paguDpa > 0 ? formatRupiah(s.paguDpa) : '—'}
                            {s.dpaRows > 0 && (
                              <div className="text-[10px] text-slate-400">{s.dpaRows} rincian</div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                            {s.opdCount > 0 ? formatRupiah(s.opdNilai) : '—'}
                            <div className="text-[10px] text-slate-400">{s.opdCount} baris</div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-blue-800 whitespace-nowrap">
                            {s.perbendCount > 0 ? formatRupiah(s.perbendNilai) : '—'}
                            <div className="text-[10px] text-slate-400">{s.perbendCount} baris</div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-indigo-800 whitespace-nowrap">
                            {s.kasdaCount > 0 ? formatRupiah(s.kasdaNilai) : '—'}
                            <div className="text-[10px] text-slate-400">{s.kasdaCount} baris</div>
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-emerald-700 whitespace-nowrap">
                            {s.finalCount > 0 ? formatRupiah(s.finalNilai) : '—'}
                            <div className="text-[10px] font-normal text-slate-500">{s.finalCount} baris</div>
                          </td>
                          <td
                            className={`px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                              over ? 'text-red-700 font-semibold' : 'text-slate-700'
                            }`}
                          >
                            {s.paguDpa > 0 ? formatRupiah(s.sisaPagu) : '—'}
                          </td>
                          <td
                            className={`px-6 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                              over ? 'text-red-700 font-semibold' : 'text-slate-700'
                            }`}
                          >
                            {s.persenSerapan != null ? `${s.persenSerapan.toFixed(1)}%` : '—'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
                {filteredSourceRows.length > 0 && (
                  <tfoot className="bg-slate-50 border-t border-slate-300 font-semibold text-slate-900 sticky bottom-0">
                    <tr>
                      <td className="px-6 py-3">Total Seluruh Baris</td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatRupiah(sourceTotals.paguDpa)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatRupiah(sourceTotals.opdNilai)}
                        <div className="text-[10px] font-normal text-slate-500">{sourceTotals.opdCount} baris</div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatRupiah(sourceTotals.perbendNilai)}
                        <div className="text-[10px] font-normal text-slate-500">{sourceTotals.perbendCount} baris</div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatRupiah(sourceTotals.kasdaNilai)}
                        <div className="text-[10px] font-normal text-slate-500">{sourceTotals.kasdaCount} baris</div>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-emerald-800 whitespace-nowrap">
                        {formatRupiah(sourceTotals.finalNilai)}
                        <div className="text-[10px] font-normal text-slate-500">{sourceTotals.finalCount} baris</div>
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-mono tabular-nums whitespace-nowrap ${
                          sourceTotals.paguDpa > 0 && totSisaPagu < 0 ? 'text-red-700' : 'text-slate-900'
                        }`}
                      >
                        {sourceTotals.paguDpa > 0 ? formatRupiah(totSisaPagu) : '—'}
                      </td>
                      <td
                        className={`px-6 py-3 text-right font-mono tabular-nums whitespace-nowrap ${
                          sourceTotals.paguDpa > 0 && totSisaPagu < 0 ? 'text-red-700' : 'text-slate-900'
                        }`}
                      >
                        {totSerapanPct != null ? `${totSerapanPct}%` : '—'}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>

          {/* Breakdown Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <h2 className="text-sm font-semibold text-slate-900">
                {profile.role === 'opd' ? 'Progres Rekonsiliasi per Bulan' : 'Progres Rekonsiliasi per Perangkat Daerah'}
              </h2>
              <span className="text-xs text-slate-500">
                {profile.role === 'opd' ? `${monthBreakdown.length} bulan aktif` : `${opdBreakdown.length} Perangkat Daerah`}
              </span>
            </div>

            <div className="overflow-x-auto">
              {profile.role === 'opd' ? (
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-6 py-3 text-left font-semibold">Bulan</th>
                      <th className="px-4 py-3 text-right font-semibold">Baris</th>
                      <th className="px-4 py-3 text-right font-semibold">Nilai Realisasi</th>
                      <th className="px-4 py-3 text-right font-semibold">Menunggu Pengisian</th>
                      <th className="px-4 py-3 text-right font-semibold">Perlu Rekonsiliasi</th>
                      <th className="px-6 py-3 text-right font-semibold">Final</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {monthBreakdown.map((m) => (
                      <tr key={m.bulan} className="hover:bg-slate-50">
                        <td className="px-6 py-3 font-medium text-slate-900">{m.bulan}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">{m.total}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900">{formatRupiah(m.nilai)}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-amber-700">{m.menunggu}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-red-700">{m.perluRekon}</td>
                        <td className="px-6 py-3 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                          {m.final} ({pct(m.final, m.total)}%)
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-6 py-3 text-left font-semibold">Kode SKPD</th>
                      <th className="px-4 py-3 text-left font-semibold">Nama Perangkat Daerah</th>
                      <th className="px-4 py-3 text-right font-semibold">Realisasi</th>
                      <th className="px-4 py-3 text-right font-semibold">Perangkat Daerah</th>
                      <th className="px-4 py-3 text-right font-semibold">Perbendaharaan</th>
                      <th className="px-4 py-3 text-right font-semibold">Kas Daerah</th>
                      <th className="px-4 py-3 text-right font-semibold">Selisih</th>
                      <th className="px-6 py-3 text-right font-semibold">Final</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {opdBreakdown.map(([kode, s]) => (
                      <tr key={kode} className="hover:bg-slate-50">
                        <td className="px-6 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">{kode}</td>
                        <td className="px-4 py-3 font-medium text-slate-900">{s.namaOpd}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                          {formatRupiah(s.nilai)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                          {s.opd}/{s.total}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                          {s.perbend}/{s.total}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-700">
                          {s.kasda}/{s.total}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-red-700 font-medium">
                          {s.perluRekon}
                        </td>
                        <td className="px-6 py-3 text-right font-mono tabular-nums text-emerald-700 font-semibold whitespace-nowrap">
                          {s.final}/{s.total} ({pct(s.final, s.total)}%)
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          {/* Recent status summary footer line */}
          <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
            <span>Keterangan Status:</span>
            <span className="text-amber-700 font-medium">{STATUS_LABELS.MENUNGGU}</span>
            <span>·</span>
            <span className="text-red-700 font-medium">{STATUS_LABELS.PERLU_REKON}</span>
            <span>·</span>
            <span className="text-emerald-700 font-medium">{STATUS_LABELS.FINAL_OTOMATIS}</span>
            <span>·</span>
            <span className="text-emerald-800 font-medium">{STATUS_LABELS.FINAL_REKON}</span>
          </div>
        </>
      )}
    </div>
  );
}
