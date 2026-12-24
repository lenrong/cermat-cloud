import { useMemo, useState } from 'react';
import { Download, Check, AlertCircle } from 'lucide-react';
import { MONTHS, type OpdItem, type RealisasiItem, type RiwayatLog, type UserProfile } from '../types';
import {
  exportAuditTrail,
  exportLaporanGabungan4Versi,
  exportPerbandinganVersi,
  exportRekapPerOpd,
  exportRekapSumberDana,
} from '../lib/excelEngine';

interface LaporanViewProps {
  profile: UserProfile;
  realisasi: RealisasiItem[];
  opdList: OpdItem[];
  riwayat: RiwayatLog[];
}

export function LaporanView({ profile, realisasi, opdList, riwayat }: LaporanViewProps) {
  const [bulan, setBulan] = useState<string>('ALL');
  const [kodeOpd, setKodeOpd] = useState<string>('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const filtered = useMemo(() => {
    return realisasi.filter((r) => {
      if (bulan !== 'ALL' && r.bulan !== bulan) return false;
      if (kodeOpd !== 'ALL' && r.kodeOpd !== kodeOpd) return false;
      return true;
    });
  }, [realisasi, bulan, kodeOpd]);

  const selisihRows = useMemo(
    () => filtered.filter((r) => r.statusRekon === 'PERLU_REKON'),
    [filtered],
  );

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
      title: 'Laporan Tahunan Gabungan (AB/AC + 4 Versi)',
      desc: '1 sheet siap pivot berisi kolom AB Sumber Dana Final, AC Bulan, ditambah kolom DPA, OPD, Perbend, dan Kasda.',
      meta: `${filtered.length} baris`,
      action: () => exportLaporanGabungan4Versi(filtered, 'Laporan_Tahunan_Gabungan_4_Versi'),
      disabled: filtered.length === 0,
    },
    {
      id: 'perbandingan',
      title: 'Perbandingan 4 Versi vs DPA',
      desc: 'Menampilkan perbandingan sumber dana OPD, Perbendaharaan, Kasda, Final, dan penanda selisih terhadap DPA pembanding.',
      meta: `${filtered.length} baris`,
      action: () => exportPerbandinganVersi(filtered, 'Perbandingan_4_Versi_DPA'),
      disabled: filtered.length === 0,
    },
    {
      id: 'selisih',
      title: 'Daftar Selisih / Perlu Rekonsiliasi',
      desc: 'Khusus baris yang memiliki perbedaan pilihan antar OPD, Perbendaharaan, dan Kasda untuk bahan rapat rekonsiliasi.',
      meta: `${selisihRows.length} baris`,
      action: () => exportPerbandinganVersi(selisihRows, 'Daftar_Selisih_Perlu_Rekon'),
      disabled: selisihRows.length === 0,
    },
    {
      id: 'sumberdana',
      title: 'Rekap per Sumber Dana Final',
      desc: 'Ringkasan nilai realisasi dan jumlah baris yang dikelompokkan berdasarkan Sumber Dana Final.',
      meta: `${filtered.length} baris sumber`,
      action: () => exportRekapSumberDana(filtered),
      disabled: filtered.length === 0,
    },
    {
      id: 'opd',
      title: 'Rekap Progres per OPD / SKPD',
      desc: 'Persentase pengisian OPD, Perbendaharaan, Kasda, jumlah selisih, dan tingkat penyelesaian Final per OPD.',
      meta: `${new Set(filtered.map((r) => r.kodeOpd)).size} OPD`,
      action: () => exportRekapPerOpd(filtered),
      disabled: filtered.length === 0,
    },
    {
      id: 'audit',
      title: 'Audit Trail / Riwayat Perubahan',
      desc: 'Seluruh catatan isian role, kuncian SP2D, keputusan rekonsiliasi, pembuatan BA, dan impor data.',
      meta: `${riwayat.length} entri`,
      action: () => exportAuditTrail(riwayat),
      disabled: riwayat.length === 0,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">Ekspor multi-format Excel (.xlsx)</p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">Multi Laporan APBD</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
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
              className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg max-w-[240px] focus:outline-none focus:border-blue-600"
            >
              <option value="ALL">Semua OPD</option>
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
