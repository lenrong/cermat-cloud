import { useMemo, useState } from 'react';
import { FileCheck2, Printer, Download, Check, AlertCircle, Eye } from 'lucide-react';
import {
  MONTHS,
  type BaRekon,
  type BaRekonItem,
  type OpdItem,
  type RealisasiItem,
  type UserProfile,
} from '../types';
import { formatDateIndo, formatRupiah } from '../lib/reconcile';
import { exportBaRekonExcel } from '../lib/excelEngine';

interface BaRekonViewProps {
  profile: UserProfile;
  realisasi: RealisasiItem[];
  opdList: OpdItem[];
  baList: BaRekon[];
  onGenerateBa: (params: {
    rows: RealisasiItem[];
    bulan: string;
    tahun: number;
    kodeOpd: string;
    namaOpd: string;
    penandatanganOpd: string;
    penandatanganPerbend: string;
    penandatanganKasda: string;
    penandatanganAdmin: string;
    catatan: string;
  }) => Promise<string>;
  onLoadBaItems: (baId: string) => Promise<BaRekonItem[]>;
  onFinalizeBa: (baId: string) => Promise<void>;
}

export function BaRekonView({
  profile,
  realisasi,
  opdList,
  baList,
  onGenerateBa,
  onLoadBaItems,
  onFinalizeBa,
}: BaRekonViewProps) {
  const canCreate = profile.role === 'admin' || profile.role === 'perbend' || profile.role === 'kasda';

  const [bulan, setBulan] = useState<string>('ALL');
  const [tahun, setTahun] = useState<number>(new Date().getFullYear());
  const [kodeOpd, setKodeOpd] = useState<string>('');
  const [ttdOpd, setTtdOpd] = useState('');
  const [ttdPerbend, setTtdPerbend] = useState('');
  const [ttdKasda, setTtdKasda] = useState('');
  const [ttdAdmin, setTtdAdmin] = useState('');
  const [catatan, setCatatan] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [previewBa, setPreviewBa] = useState<BaRekon | null>(null);
  const [previewItems, setPreviewItems] = useState<BaRekonItem[]>([]);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const candidateRows = useMemo(() => {
    return realisasi.filter((r) => {
      if (r.statusRekon !== 'FINAL_OTOMATIS' && r.statusRekon !== 'FINAL_REKON') return false;
      if (bulan !== 'ALL' && r.bulan !== bulan) return false;
      if (kodeOpd && r.kodeOpd !== kodeOpd) return false;
      return true;
    });
  }, [realisasi, bulan, kodeOpd]);

  async function handleGenerate() {
    setBusy(true);
    setFeedback(null);
    try {
      const selectedOpd = opdList.find((o) => o.kodeOpd === kodeOpd);
      await onGenerateBa({
        rows: candidateRows,
        bulan: bulan === 'ALL' ? 'Semua Bulan' : bulan,
        tahun,
        kodeOpd,
        namaOpd: selectedOpd?.namaOpd || '',
        penandatanganOpd: ttdOpd,
        penandatanganPerbend: ttdPerbend,
        penandatanganKasda: ttdKasda,
        penandatanganAdmin: ttdAdmin,
        catatan,
      });
      setFeedback({ type: 'ok', text: `BA Rekon berhasil dibuat otomatis (${candidateRows.length} baris).` });
      setCatatan('');
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal membuat BA Rekon.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenPreview(ba: BaRekon) {
    setPreviewBa(ba);
    setLoadingPreview(true);
    try {
      const items = await onLoadBaItems(ba.id);
      setPreviewItems(items);
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleDownloadExcel(ba: BaRekon) {
    const items = previewBa?.id === ba.id ? previewItems : await onLoadBaItems(ba.id);
    await exportBaRekonExcel(ba, items);
  }

  return (
    <div className="space-y-6">
      <div className="no-print">
        <p className="text-xs font-medium text-slate-500">
          Berita Acara dibuat otomatis dari hasil Final Otomatis dan Keputusan Rekon
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
          Berita Acara Rekonsiliasi (BA Rekon)
        </h1>
      </div>

      {feedback && (
        <div
          className={`no-print flex items-center gap-2 px-4 py-3 rounded-lg border text-sm ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {feedback.type === 'ok' ? <Check className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Generator Card */}
      {canCreate && (
        <div className="no-print bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Buat BA Rekon Otomatis Baru</h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {candidateRows.length} baris siap masuk BA (Final Otomatis + Final Rekon)
            </span>
          </div>

          <div className="grid sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Bulan</label>
              <select
                value={bulan}
                onChange={(e) => setBulan(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              >
                <option value="ALL">Semua Bulan</option>
                {MONTHS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Tahun Anggaran</label>
              <input
                type="number"
                value={tahun}
                onChange={(e) => setTahun(Number(e.target.value) || new Date().getFullYear())}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg font-mono tabular-nums focus:outline-none focus:border-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">OPD / SKPD</label>
              <select
                value={kodeOpd}
                onChange={(e) => setKodeOpd(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              >
                <option value="">Semua OPD (Lintas SKPD)</option>
                {opdList.map((o) => (
                  <option key={o.id} value={o.kodeOpd}>
                    {o.kodeOpd} - {o.namaOpd}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="text"
              value={ttdOpd}
              onChange={(e) => setTtdOpd(e.target.value)}
              placeholder="Penandatangan OPD/SKPD"
              className="px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
            />
            <input
              type="text"
              value={ttdPerbend}
              onChange={(e) => setTtdPerbend(e.target.value)}
              placeholder="Penandatangan Perbendaharaan"
              className="px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
            />
            <input
              type="text"
              value={ttdKasda}
              onChange={(e) => setTtdKasda(e.target.value)}
              placeholder="Penandatangan Kasda"
              className="px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
            />
            <input
              type="text"
              value={ttdAdmin}
              onChange={(e) => setTtdAdmin(e.target.value)}
              placeholder="Penandatangan Pimpinan / Admin"
              className="px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
              placeholder="Catatan Berita Acara (opsional)"
              className="flex-1 min-w-[240px] px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
            />
            <button
              type="button"
              disabled={busy || candidateRows.length === 0}
              onClick={handleGenerate}
              className="inline-flex items-center gap-2 px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <FileCheck2 className="w-4 h-4" />
              {busy ? 'Membuat BA...' : 'Generate BA Rekon'}
            </button>
          </div>
        </div>
      )}

      {/* List of BA Rekon */}
      <div className="no-print bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Arsip BA Rekon</h2>
          <span className="text-xs text-slate-500 tabular-nums">{baList.length} dokumen</span>
        </div>

        {baList.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">Belum ada Berita Acara Rekonsiliasi.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {baList.map((ba) => (
              <div key={ba.id} className="px-6 py-4 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-slate-900">{ba.nomorBa}</span>
                    <span className="text-slate-300">·</span>
                    <span className={`text-xs font-semibold ${ba.statusBa === 'FINAL' ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {ba.statusBa}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600">{ba.judul}</div>
                  <div className="text-[11px] text-slate-500 tabular-nums">
                    {formatDateIndo(ba.tanggalBa)} · {ba.jumlahBaris} baris ({ba.jumlahSamaOtomatis} otomatis, {ba.jumlahSelisih} rekon) · {formatRupiah(ba.totalNilai)}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleOpenPreview(ba)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 hover:bg-slate-100 rounded-lg text-slate-700 cursor-pointer whitespace-nowrap"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Lihat / Cetak
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadExcel(ba)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 hover:bg-slate-100 rounded-lg text-slate-700 cursor-pointer whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Excel
                  </button>
                  {canCreate && ba.statusBa === 'DRAFT' && (
                    <button
                      type="button"
                      onClick={() => onFinalizeBa(ba.id)}
                      className="px-3 py-1.5 text-xs font-medium bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      Sahkan BA
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Printable BA Rekon Sheet */}
      {previewBa && (
        <div className="print-sheet bg-white border border-slate-200 rounded-xl p-8 space-y-6">
          <div className="no-print flex items-center justify-between gap-4 pb-4 border-b border-slate-200">
            <span className="text-xs font-medium text-slate-500">Pratinjau Cetak Resmi</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-lg cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Cetak / Simpan PDF
              </button>
              <button
                type="button"
                onClick={() => setPreviewBa(null)}
                className="px-3 py-1.5 border border-slate-300 hover:bg-slate-50 text-xs font-medium rounded-lg cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>

          <div className="text-center space-y-1 border-b-2 border-slate-900 pb-4">
            <h2 className="text-lg font-bold tracking-tight text-slate-900 uppercase">
              Berita Acara Rekonsiliasi Sumber Dana Realisasi APBD
            </h2>
            <div className="font-mono text-sm font-medium text-slate-800">Nomor: {previewBa.nomorBa}</div>
            <div className="text-xs text-slate-600">
              Periode: {previewBa.bulan} {previewBa.tahun} · OPD: {previewBa.namaOpd || 'Semua OPD / Lintas SKPD'}
            </div>
            <div className="text-[10px] text-slate-500">
              Diterbitkan melalui CERMAT CLOUD (Cek dan Rekonsiliasi Manajemen Transaksi Berbasis Cloud) · © lenrong_ganteng
            </div>
          </div>

          <p className="text-sm text-slate-700 leading-relaxed">
            Pada tanggal <strong>{formatDateIndo(previewBa.tanggalBa)}</strong>, telah dilaksanakan rekonsiliasi sumber dana realisasi SP2D dengan total <strong>{previewBa.jumlahBaris}</strong> baris rekening senilai <strong>{formatRupiah(previewBa.totalNilai)}</strong>, terdiri atas <strong>{previewBa.jumlahSamaOtomatis}</strong> baris sepakat otomatis dan <strong>{previewBa.jumlahSelisih}</strong> baris keputusan rekonsiliasi selisih. Seluruh isian asli OPD, Perbendaharaan, dan Kasda tetap disimpan tanpa perubahan sebagai jejak audit.
          </p>

          {loadingPreview ? (
            <div className="text-xs text-slate-500 py-4">Memuat lampiran rincian SP2D...</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border border-slate-300">
                <thead className="bg-slate-100 text-slate-800">
                  <tr>
                    <th className="border border-slate-300 px-2 py-2 text-left">No</th>
                    <th className="border border-slate-300 px-2 py-2 text-left">No SP2D</th>
                    <th className="border border-slate-300 px-2 py-2 text-left">OPD</th>
                    <th className="border border-slate-300 px-2 py-2 text-right">Nilai</th>
                    <th className="border border-slate-300 px-2 py-2 text-left">DPA</th>
                    <th className="border border-slate-300 px-2 py-2 text-left">OPD</th>
                    <th className="border border-slate-300 px-2 py-2 text-left">Perbend</th>
                    <th className="border border-slate-300 px-2 py-2 text-left">Kasda</th>
                    <th className="border border-slate-300 px-2 py-2 text-left">Final</th>
                  </tr>
                </thead>
                <tbody>
                  {previewItems.map((it, idx) => (
                    <tr key={it.id}>
                      <td className="border border-slate-300 px-2 py-1.5 tabular-nums">{idx + 1}</td>
                      <td className="border border-slate-300 px-2 py-1.5 font-mono">{it.noSp2d}</td>
                      <td className="border border-slate-300 px-2 py-1.5">{it.namaOpd}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatRupiah(it.nilaiRealisasi)}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5">{it.dpaSumberDana || '-'}</td>
                      <td className="border border-slate-300 px-2 py-1.5">{it.sumberDanaOpd || '-'}</td>
                      <td className="border border-slate-300 px-2 py-1.5">{it.sumberDanaPerbend || '-'}</td>
                      <td className="border border-slate-300 px-2 py-1.5">{it.sumberDanaKasda || '-'}</td>
                      <td className="border border-slate-300 px-2 py-1.5 font-semibold">{it.sumberDanaFinal}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {previewBa.catatan && (
            <div className="text-xs text-slate-700">
              <strong>Catatan:</strong> {previewBa.catatan}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 pt-8 text-center text-xs text-slate-800">
            <div className="space-y-12">
              <div className="font-semibold">Perwakilan SKPD / OPD</div>
              <div className="border-t border-slate-400 pt-1">{previewBa.penandatanganOpd || '________________'}</div>
            </div>
            <div className="space-y-12">
              <div className="font-semibold">Perbendaharaan</div>
              <div className="border-t border-slate-400 pt-1">{previewBa.penandatanganPerbend || '________________'}</div>
            </div>
            <div className="space-y-12">
              <div className="font-semibold">Kasda</div>
              <div className="border-t border-slate-400 pt-1">{previewBa.penandatanganKasda || '________________'}</div>
            </div>
            <div className="space-y-12">
              <div className="font-semibold">Admin / Pimpinan</div>
              <div className="border-t border-slate-400 pt-1">{previewBa.penandatanganAdmin || '________________'}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
