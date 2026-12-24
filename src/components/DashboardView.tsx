import { useMemo } from 'react';
import { ArrowRight, Upload, CheckCircle2, AlertTriangle, Clock, Database } from 'lucide-react';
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

interface DashboardViewProps {
  profile: UserProfile;
  realisasi: RealisasiItem[];
  dpaItems: DpaItem[];
  loading: boolean;
  onNavigate: (tab: ActiveTab) => void;
  onSeedSample: () => Promise<void>;
  seeding: boolean;
}

export function DashboardView({
  profile,
  realisasi,
  dpaItems,
  loading,
  onNavigate,
  onSeedSample,
  seeding,
}: DashboardViewProps) {
  const stats = useMemo(() => {
    const total = realisasi.length;
    const totalNilai = realisasi.reduce((s, r) => s + r.nilaiRealisasi, 0);
    const opdFilled = realisasi.filter((r) => !!r.sumberDanaOpd).length;
    const perbendFilled = realisasi.filter((r) => !!r.sumberDanaPerbend).length;
    const kasdaFilled = realisasi.filter((r) => !!r.sumberDanaKasda).length;
    const finalAuto = realisasi.filter((r) => r.statusRekon === 'FINAL_OTOMATIS').length;
    const finalRekon = realisasi.filter((r) => r.statusRekon === 'FINAL_REKON').length;
    const perluRekon = realisasi.filter((r) => r.statusRekon === 'PERLU_REKON').length;
    const menunggu = realisasi.filter((r) => r.statusRekon === 'MENUNGGU').length;
    const lockedCount = realisasi.filter((r) => r.isLocked).length;
    const sp2dSet = new Set(realisasi.map((r) => r.noSp2d));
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
  }, [realisasi]);

  const opdBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { namaOpd: string; total: number; nilai: number; opd: number; perbend: number; kasda: number; perluRekon: number; final: number }
    >();
    for (const r of realisasi) {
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
  }, [realisasi]);

  const monthBreakdown = useMemo(() => {
    return MONTHS.map((m) => {
      const items = realisasi.filter((r) => r.bulan === m);
      return {
        bulan: m,
        total: items.length,
        nilai: items.reduce((s, r) => s + r.nilaiRealisasi, 0),
        final: items.filter((r) => r.statusRekon === 'FINAL_OTOMATIS' || r.statusRekon === 'FINAL_REKON').length,
        perluRekon: items.filter((r) => r.statusRekon === 'PERLU_REKON').length,
        menunggu: items.filter((r) => r.statusRekon === 'MENUNGGU').length,
      };
    }).filter((m) => m.total > 0);
  }, [realisasi]);

  const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0);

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

  if (!realisasi.length) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-2xl mx-auto mt-6 space-y-4">
        <Database className="w-8 h-8 text-slate-400 mx-auto" />
        <h2 className="text-lg font-semibold text-slate-900">Belum Ada Data Realisasi</h2>
        <p className="text-sm text-slate-600 leading-relaxed">
          {profile.role === 'admin'
            ? 'Mulai dengan mengimpor file Rekap Sumber Dana (DPA) dan Laporan Realisasi SP2D per bulan, atau muat data contoh untuk mencoba alur 4 versi dan rekonsiliasi.'
            : profile.role === 'opd'
              ? `Belum ada data realisasi untuk ${profile.namaOpd || profile.kodeOpd}. Hubungi Admin untuk mengimpor data.`
              : 'Belum ada data realisasi yang diimpor oleh Admin.'}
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Dashboard {ROLE_LABELS[profile.role]}
            {profile.role === 'opd' && profile.namaOpd ? ` · ${profile.namaOpd}` : ''}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
            Ringkasan Sumber Dana Realisasi SP2D
          </h1>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <span className="tabular-nums">{dpaItems.length} baris DPA pembanding</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{stats.lockedCount} baris terkunci</span>
        </div>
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
            {stats.finalAuto} otomatis · {stats.finalRekon} via rekon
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
            Selisih antar role · tidak ada otomatis menang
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
            OPD {stats.opdFilled}/{stats.total} · Prb {stats.perbendFilled}/{stats.total} · Ksd {stats.kasdaFilled}/{stats.total}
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
                Buka Pengisian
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
            { label: 'Versi SKPD / OPD', count: stats.opdFilled, color: 'bg-slate-800' },
            { label: 'Versi Perbendaharaan', count: stats.perbendFilled, color: 'bg-blue-700' },
            { label: 'Versi Kasda', count: stats.kasdaFilled, color: 'bg-indigo-700' },
            { label: 'Status Final', count: stats.finalTotal, color: 'bg-emerald-700' },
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

      {/* Breakdown Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <h2 className="text-sm font-semibold text-slate-900">
            {profile.role === 'opd' ? 'Progres per Bulan' : 'Progres per SKPD / OPD'}
          </h2>
          <span className="text-xs text-slate-500">
            {profile.role === 'opd' ? `${monthBreakdown.length} bulan aktif` : `${opdBreakdown.length} OPD`}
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
                  <th className="px-4 py-3 text-right font-semibold">Menunggu</th>
                  <th className="px-4 py-3 text-right font-semibold">Perlu Rekon</th>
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
                  <th className="px-6 py-3 text-left font-semibold">Kode OPD</th>
                  <th className="px-4 py-3 text-left font-semibold">Nama OPD / SKPD</th>
                  <th className="px-4 py-3 text-right font-semibold">Realisasi</th>
                  <th className="px-4 py-3 text-right font-semibold">OPD</th>
                  <th className="px-4 py-3 text-right font-semibold">Perbend</th>
                  <th className="px-4 py-3 text-right font-semibold">Kasda</th>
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
        <span>Status legenda:</span>
        <span className="text-amber-700 font-medium">{STATUS_LABELS.MENUNGGU}</span>
        <span>·</span>
        <span className="text-red-700 font-medium">{STATUS_LABELS.PERLU_REKON}</span>
        <span>·</span>
        <span className="text-emerald-700 font-medium">{STATUS_LABELS.FINAL_OTOMATIS}</span>
        <span>·</span>
        <span className="text-emerald-800 font-medium">{STATUS_LABELS.FINAL_REKON}</span>
      </div>
    </div>
  );
}
