import { useMemo, useState } from 'react';
import { Download, Check, AlertCircle } from 'lucide-react';
import { MONTHS, type DpaItem, type OpdItem, type RealisasiItem, type RiwayatLog, type UserProfile } from '../types';
import { fetchAllRiwayatForExport } from '../lib/apiService';
import {
  exportAuditTrail,
  exportLaporanGabungan4Versi,
  exportPerbandinganVersi,
  exportRekapPerOpd,
  exportRekapSumberDana,
  exportRekapSumberDanaSemuaVersi,
} from '../lib/excelEngine';

interface LaporanViewProps {
  profile: UserProfile;
  realisasi: RealisasiItem[];
  dpaItems: DpaItem[];
  opdList: OpdItem[];
  riwayat: RiwayatLog[];
  riwayatTotal?: number;
}

export function LaporanView({ profile, realisasi, dpaItems, opdList, riwayat, riwayatTotal }: LaporanViewProps) {
  const [tahun, setTahun] = useState<string>('ALL');
  const [bulan, setBulan] = useState<string>('ALL');
  const [kodeOpd, setKodeOpd] = useState<string>('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const tahunOptions = useMemo(() => {
    const set = new Set<number>();
    for (const r of realisasi) if (r.tahun) set.add(r.tahun);
    for (const d of dpaItems) if (d.tahun) set.add(d.tahun);
    return Array.from(set).sort((a, b) => b - a);
  }, [realisasi, dpaItems]);

  const filtered = useMemo(() => {
    return realisasi.filter((r) => {
      if (tahun !== 'ALL' && String(r.tahun) !== tahun) return false;
      if (bulan !== 'ALL' && r.bulan !== bulan) return false;
      if (kodeOpd !== 'ALL' && r.kodeOpd !== kodeOpd) return false;
      return true;
    });
  }, [realisasi, tahun, bulan, kodeOpd]);

  const filteredDpa = useMemo(() => {
    return dpaItems.filter((d) => {
      if (tahun !== 'ALL' && String(d.tahun) !== tahun) return false;
      if (kodeOpd !== 'ALL' && d.kodeOpd !== kodeOpd) return false;
      return true;
    });
  }, [dpaItems, tahun, kodeOpd]);

  const selisihRows = useMemo(
    () => filtered.filter((r) => r.statusRekon === 'PERLU_REKON'),
    [filtered],
  );

  const effectiveRiwayatTotal = riwayatTotal ?? riwayat.length;

  async function runExport(id: string, fn: () => Promise<void>, label: string) {
    setBusyId(id);
    setMsg(null);
    try {
      await fn();
      setMsg({ type: 'ok', text: `Berhasil mengunduh ${label}.` });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : `Gagal mengekspor ${label}.` });
    } finally {
      setBusyId(null);
    }
  }

  const reports = [
    {
      id: 'gabungan',
      title: 'Laporan Tahunan Gabungan (Kolom AB dan AC serta Empat Versi)',
      desc: 'Satu lembar kerja siap olah tabel pivot yang memuat kolom AB Sumber Dana Final, kolom AC Bulan, serta perbandingan Data DPA, Perangkat Daerah, Perbendaharaan, dan Kas Daerah.',
      meta: `${filtered.length} baris transaksi`,
      action: () => exportLaporanGabungan4Versi(filtered, 'Laporan_Tahunan_Gabungan_4_Versi'),
      disabled: filtered.length === 0,
    },
    {
      id: 'perbandingan',
      title: 'Perbandingan Empat Versi terhadap DPA',
      desc: 'Menampilkan perbandingan sumber dana versi Perangkat Daerah, Perbendaharaan, Kas Daerah, Keputusan Final, serta penanda selisih terhadap Data DPA pembanding.',
      meta: `${filtered.length} baris transaksi`,
      action: () => exportPerbandinganVersi(filtered, 'Perbandingan_4_Versi_DPA'),
      disabled: filtered.length === 0,
    },
    {
      id: 'selisih',
      title: 'Daftar Selisih yang Memerlukan Rekonsiliasi',
      desc: 'Khusus baris transaksi yang memiliki perbedaan penetapan antara Perangkat Daerah, Perbendaharaan, dan Kas Daerah sebagai bahan rapat rekonsiliasi.',
      meta: `${selisihRows.length} baris selisih`,
      action: () => exportPerbandinganVersi(selisihRows, 'Daftar_Selisih_Perlu_Rekonsiliasi'),
      disabled: selisihRows.length === 0,
    },
    {
      id: 'sumberdana_vers',
      title: 'Rekapitulasi Sumber Dana (Seluruh Versi)',
      desc: 'Ringkasan nilai realisasi per sumber dana untuk Pagu DPA, versi Perangkat Daerah, Perbendaharaan, Kas Daerah, Keputusan Final, Sisa Pagu, dan Serapan.',
      meta: `${filtered.length} baris transaksi`,
      action: () => exportRekapSumberDanaSemuaVersi(filtered, filteredDpa, 'Rekapitulasi_Sumber_Dana_Semua_Versi'),
      disabled: filtered.length === 0 && filteredDpa.length === 0,
    },
    {
      id: 'sumberdana',
      title: 'Rekapitulasi per Sumber Dana Final',
      desc: 'Ringkasan nilai realisasi dan jumlah baris transaksi yang dikelompokkan berdasarkan Sumber Dana Final.',
      meta: `${filtered.length} baris sumber dana`,
      action: () => exportRekapSumberDana(filtered),
      disabled: filtered.length === 0,
    },
    {
      id: 'opd',
      title: 'Rekapitulasi Progres per Perangkat Daerah',
      desc: 'Persentase pengisian oleh Perangkat Daerah, Perbendaharaan, Kas Daerah, jumlah selisih, dan tingkat penyelesaian Final per Perangkat Daerah.',
      meta: `${new Set(filtered.map((r) => r.kodeOpd)).size} Perangkat Daerah`,
      action: () => exportRekapPerOpd(filtered),
      disabled: filtered.length === 0,
    },
    {
      id: 'audit',
      title: 'Riwayat Jejak Audit dan Perubahan Data',
      desc: 'Seluruh catatan pengisian oleh masing-masing peran, penguncian SP2D, keputusan rekonsiliasi, penyusunan Berita Acara Rekonsiliasi, dan impor data (lengkap tanpa batas baris).',
      meta: `${effectiveRiwayatTotal.toLocaleString('id-ID')} entri`,
      action: async () => {
        const allLogs = await fetchAllRiwayatForExport();
        await exportAuditTrail(allLogs);
      },
      disabled: effectiveRiwayatTotal === 0,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">Ekspor beragam format Excel (.xlsx)</p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">Laporan dan Ekspor Data APBD</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {tahunOptions.length > 0 && (
            <select
              value={tahun}
              onChange={(e) => setTahun(e.target.value)}
              className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
            >
              <option value="ALL">Semua Tahun</option>
              {tahunOptions.map((y) => (
                <option key={y} value={String(y)}>
                  Tahun {y}
                </option>
              ))}
            </select>
          )}

          <select
            value={bulan}
            onChange={(e) => setBulan(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
          >
            <option value="ALL">Semua Bulan</option>
            {MONTHS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          {profile.role !== 'opd' && (
            <select
              value={kodeOpd}
              onChange={(e) => setKodeOpd(e.target.value)}
              className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg max-w-[260px] focus:outline-none focus:border-blue-600"
            >
              <option value="ALL">Semua Perangkat Daerah</option>
              {opdList.map((o) => (
                <option key={o.id} value={o.kodeOpd}>
                  {o.kodeOpd} - {o.namaOpd}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {msg && (
        <div
          className={`flex items-center gap-2 px-4 py-3 rounded-lg border text-sm ${
            msg.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {msg.type === 'ok' ? <Check className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{msg.text}</span>
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-4">
        {reports.map((rep) => (
          <div
            key={rep.id}
            className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
          >
            <div className="space-y-1.5">
              <div className="text-xs text-slate-500 tabular-nums">{rep.meta}</div>
              <h2 className="text-base font-semibold text-slate-900">{rep.title}</h2>
              <p className="text-xs text-slate-600 leading-relaxed">{rep.desc}</p>
            </div>
            <div>
              <button
                type="button"
                disabled={rep.disabled || busyId === rep.id}
                onClick={() => runExport(rep.id, rep.action, rep.title)}
                className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                {busyId === rep.id ? 'Menyiapkan...' : 'Unduh Excel (.xlsx)'}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
