import { useEffect, useMemo, useState } from 'react';
import { FileCheck2, Printer, Download, Check, AlertCircle, Eye, Trash2 } from 'lucide-react';
import {
  MONTHS,
  type BaRekon,
  type BaRekonItem,
  type OpdItem,
  type RealisasiItem,
  type UserProfile,
} from '../types';
import { formatDateIndo, formatDateTimeIndo, formatRupiah } from '../lib/reconcile';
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
    penandatanganAdmin?: string;
    catatan: string;
  }) => Promise<string>;
  onLoadBaItems: (baId: string) => Promise<BaRekonItem[]>;
  onFinalizeBa: (baId: string) => Promise<{ finalized: boolean; persetujuanRoles: string[] }>;
  onRejectFinalizeBa: (baId: string, alasan?: string) => Promise<void>;
  onProposeDeleteBa: (baId: string, alasan: string) => Promise<void>;
  onApproveDeleteBa: (baId: string) => Promise<{ deleted: boolean }>;
  onRejectDeleteBa: (baId: string, alasan?: string) => Promise<void>;
  defaultTahun?: number;
}

export function BaRekonView({
  profile,
  realisasi,
  opdList,
  baList,
  onGenerateBa,
  onLoadBaItems,
  onFinalizeBa,
  onRejectFinalizeBa,
  onProposeDeleteBa,
  onApproveDeleteBa,
  onRejectDeleteBa,
  defaultTahun,
}: BaRekonViewProps) {
  const canCreate = profile.role === 'opd' || profile.role === 'perbend' || profile.role === 'kasda';

  const [bulan, setBulan] = useState<string>('ALL');
  const [tahun, setTahun] = useState<number>(defaultTahun || new Date().getFullYear());
  useEffect(() => {
    if (defaultTahun) setTahun(defaultTahun);
  }, [defaultTahun]);
  const [kodeOpd, setKodeOpd] = useState<string>(profile.role === 'opd' ? profile.kodeOpd : '');
  const [ttdOpd, setTtdOpd] = useState('');
  const [ttdPerbend, setTtdPerbend] = useState('');
  const [ttdKasda, setTtdKasda] = useState('');
  const [catatan, setCatatan] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [archiveTab, setArchiveTab] = useState<'AKTIF' | 'USULAN' | 'TERHAPUS'>('AKTIF');
  const [deleteTargetBaId, setDeleteTargetBaId] = useState<string | null>(null);
  const [deleteReason, setDeleteReason] = useState('');

  const [previewBa, setPreviewBa] = useState<BaRekon | null>(null);
  const [previewItems, setPreviewItems] = useState<BaRekonItem[]>([]);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const effectiveKodeOpd = profile.role === 'opd' ? profile.kodeOpd : kodeOpd;

  const {
    candidateRows,
    alreadyInBaCount,
    totalInPeriod,
    filledOpdCount,
    filledPerbendCount,
    filledKasdaCount,
    missingRoleWarnings,
    pendingRekonCount,
    pendingRekonRoleWarnings,
    isPeriodComplete,
  } = useMemo(() => {
    const scopedRows = realisasi.filter((r) => {
      if (r.tahun !== tahun) return false;
      if (bulan !== 'ALL' && r.bulan !== bulan) return false;
      if (effectiveKodeOpd && r.kodeOpd !== effectiveKodeOpd) return false;
      return true;
    });

    const missingOpd = scopedRows.filter((r) => !r.sumberDanaOpd?.trim()).length;
    const missingPerbend = scopedRows.filter((r) => !r.sumberDanaPerbend?.trim()).length;
    const missingKasda = scopedRows.filter((r) => !r.sumberDanaKasda?.trim()).length;

    const missingRoleWarnings: Array<{ role: string; count: number }> = [];
    if (missingOpd > 0) missingRoleWarnings.push({ role: 'Perangkat Daerah', count: missingOpd });
    if (missingPerbend > 0) missingRoleWarnings.push({ role: 'Perbendaharaan', count: missingPerbend });
    if (missingKasda > 0) missingRoleWarnings.push({ role: 'Kas Daerah', count: missingKasda });

    const pendingRekonRows = scopedRows.filter((r) => r.statusRekon === 'PERLU_REKON');
    const pendingRoleSet = new Set<string>();
    for (const r of pendingRekonRows) {
      if (!r.usulanSumberDana) {
        pendingRoleSet.add('Perangkat Daerah');
        pendingRoleSet.add('Perbendaharaan');
        pendingRoleSet.add('Kas Daerah');
      } else {
        const approvals = Array.isArray(r.persetujuanRoles) ? r.persetujuanRoles : [];
        if (!approvals.includes('opd')) pendingRoleSet.add('Perangkat Daerah');
        if (!approvals.includes('perbend')) pendingRoleSet.add('Perbendaharaan');
        if (!approvals.includes('kasda')) pendingRoleSet.add('Kas Daerah');
      }
    }

    const matchingFinal = scopedRows.filter(
      (r) =>
        (r.statusRekon === 'FINAL_OTOMATIS' || r.statusRekon === 'FINAL_REKON') &&
        !!r.sumberDanaOpd?.trim() &&
        !!r.sumberDanaPerbend?.trim() &&
        !!r.sumberDanaKasda?.trim(),
    );
    const unassigned = matchingFinal.filter((r) => !r.baRekonId);
    const isPeriodComplete =
      scopedRows.length > 0 &&
      missingRoleWarnings.length === 0 &&
      pendingRekonRows.length === 0;

    return {
      candidateRows: unassigned,
      alreadyInBaCount: matchingFinal.length - unassigned.length,
      totalInPeriod: scopedRows.length,
      filledOpdCount: scopedRows.length - missingOpd,
      filledPerbendCount: scopedRows.length - missingPerbend,
      filledKasdaCount: scopedRows.length - missingKasda,
      missingRoleWarnings,
      pendingRekonCount: pendingRekonRows.length,
      pendingRekonRoleWarnings: Array.from(pendingRoleSet),
      isPeriodComplete,
    };
  }, [realisasi, tahun, bulan, effectiveKodeOpd]);

  const activeBas = useMemo(
    () => baList.filter((b) => b.statusBa !== 'DIHAPUS'),
    [baList],
  );
  const pendingDeleteBas = useMemo(
    () => baList.filter((b) => b.statusBa === 'DRAFT' && !!b.hapusDiusulkanOlehRole),
    [baList],
  );
  const deletedBas = useMemo(
    () => baList.filter((b) => b.statusBa === 'DIHAPUS'),
    [baList],
  );

  const displayedBas = useMemo(() => {
    if (archiveTab === 'USULAN') return pendingDeleteBas;
    if (archiveTab === 'TERHAPUS') return deletedBas;
    return activeBas;
  }, [archiveTab, activeBas, pendingDeleteBas, deletedBas]);

  async function handleGenerate() {
    if (!isPeriodComplete) {
      if (totalInPeriod === 0) {
        setFeedback({ type: 'err', text: 'Belum ada transaksi realisasi pada periode Berita Acara yang dipilih.' });
        return;
      }
      if (missingRoleWarnings.length > 0) {
        const daftarPeran = missingRoleWarnings.map((m) => `${m.role} (${m.count} transaksi)`).join(', ');
        setFeedback({
          type: 'err',
          text: `Berita Acara Rekonsiliasi belum dapat dibuat. Masih ada transaksi pada periode ini yang belum selesai diisi oleh peran: ${daftarPeran}.`,
        });
        return;
      }
      if (pendingRekonCount > 0) {
        setFeedback({
          type: 'err',
          text: `Berita Acara Rekonsiliasi belum dapat dibuat. Masih terdapat ${pendingRekonCount} transaksi selisih yang belum selesai direkonsiliasi oleh peran: ${pendingRekonRoleWarnings.join(', ')}.`,
        });
        return;
      }
    }

    setBusy(true);
    setFeedback(null);
    try {
      const selectedOpd = opdList.find((o) => o.kodeOpd === effectiveKodeOpd);
      await onGenerateBa({
        rows: candidateRows,
        bulan: bulan === 'ALL' ? 'Semua Bulan' : bulan,
        tahun,
        kodeOpd: effectiveKodeOpd,
        namaOpd: selectedOpd?.namaOpd || '',
        penandatanganOpd: ttdOpd,
        penandatanganPerbend: ttdPerbend,
        penandatanganKasda: ttdKasda,
        penandatanganAdmin: '',
        catatan,
      });
      setFeedback({ type: 'ok', text: `Berita Acara Rekonsiliasi berhasil dibuat otomatis (${candidateRows.length} baris).` });
      setCatatan('');
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal membuat Berita Acara Rekonsiliasi.' });
    } finally {
      setBusy(false);
    }
  }

  const [busyBaId, setBusyBaId] = useState<string | null>(null);

  async function handleOpenPreview(ba: BaRekon) {
    setPreviewBa(ba);
    setLoadingPreview(true);
    setFeedback(null);
    try {
      const items = await onLoadBaItems(ba.id);
      setPreviewItems(items);
    } catch (err) {
      setPreviewItems([]);
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memuat lampiran Berita Acara Rekonsiliasi.' });
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleDownloadExcel(ba: BaRekon) {
    setBusyBaId(`dl_${ba.id}`);
    setFeedback(null);
    try {
      const items = previewBa?.id === ba.id ? previewItems : await onLoadBaItems(ba.id);
      await exportBaRekonExcel(ba, items);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal mengunduh berkas Excel Berita Acara Rekonsiliasi.' });
    } finally {
      setBusyBaId(null);
    }
  }

  async function handleFinalize(ba: BaRekon) {
    setBusyBaId(`fin_${ba.id}`);
    setFeedback(null);
    try {
      const res = await onFinalizeBa(ba.id);
      setFeedback({
        type: 'ok',
        text: res.finalized
          ? `Berita Acara Rekonsiliasi ${ba.nomorBa} resmi disahkan berdasarkan persetujuan tiga peran (3/3).`
          : `Persetujuan pengesahan ${ba.nomorBa} tercatat (${res.persetujuanRoles.length}/3 peran). Menunggu persetujuan peran lainnya.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menyetujui pengesahan Berita Acara Rekonsiliasi.' });
    } finally {
      setBusyBaId(null);
    }
  }

  async function handleRejectFinalize(ba: BaRekon) {
    setBusyBaId(`rfin_${ba.id}`);
    setFeedback(null);
    try {
      await onRejectFinalizeBa(ba.id);
      setFeedback({ type: 'ok', text: `Usulan pengesahan draf ${ba.nomorBa} dibatalkan.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal membatalkan usulan pengesahan Berita Acara.' });
    } finally {
      setBusyBaId(null);
    }
  }

  async function handleProposeDelete(ba: BaRekon) {
    if (!deleteReason.trim()) {
      setFeedback({ type: 'err', text: 'Alasan penghapusan draf Berita Acara wajib diisi.' });
      return;
    }
    setBusyBaId(`pdel_${ba.id}`);
    setFeedback(null);
    try {
      await onProposeDeleteBa(ba.id, deleteReason.trim());
      setDeleteTargetBaId(null);
      setDeleteReason('');
      setFeedback({
        type: 'ok',
        text: `Usulan penghapusan draf ${ba.nomorBa} telah dikirim (1/3 menyetujui). Menunggu persetujuan dua peran lainnya.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal mengusulkan penghapusan draf.' });
    } finally {
      setBusyBaId(null);
    }
  }

  async function handleApproveDelete(ba: BaRekon) {
    setBusyBaId(`adel_${ba.id}`);
    setFeedback(null);
    try {
      const res = await onApproveDeleteBa(ba.id);
      if (res.deleted && previewBa?.id === ba.id) {
        setPreviewBa(null);
      }
      setFeedback({
        type: 'ok',
        text: res.deleted
          ? `Draf Berita Acara ${ba.nomorBa} telah dihapus atas persetujuan tiga peran. Seluruh transaksi dilepaskan dan dapat dibuatkan Berita Acara baru.`
          : `Persetujuan penghapusan draf ${ba.nomorBa} telah tercatat.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menyetujui penghapusan draf.' });
    } finally {
      setBusyBaId(null);
    }
  }

  async function handleRejectDelete(ba: BaRekon) {
    setBusyBaId(`rdel_${ba.id}`);
    setFeedback(null);
    try {
      await onRejectDeleteBa(ba.id);
      setFeedback({ type: 'ok', text: `Usulan penghapusan draf ${ba.nomorBa} dibatalkan.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal membatalkan usulan penghapusan draf.' });
    } finally {
      setBusyBaId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="no-print">
        <p className="text-xs font-medium text-slate-500">
          Berita Acara Rekonsiliasi bulanan per Perangkat Daerah diterbitkan otomatis setelah seluruh transaksi disepakati tiga pihak. Data yang telah masuk ke Berita Acara (Draf maupun Disahkan) tidak dapat digandakan kecuali draf dihapus bersama.
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
          Berita Acara Rekonsiliasi Sumber Dana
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
            <h2 className="text-sm font-semibold text-slate-900">Buat Berita Acara Rekonsiliasi Baru</h2>
            <div className="text-xs text-slate-500 tabular-nums">
              <span className="font-medium text-slate-700">{candidateRows.length}</span> baris siap masuk Berita Acara
              {alreadyInBaCount > 0 && (
                <span> · {alreadyInBaCount} baris sudah masuk Berita Acara aktif (terlindungi)</span>
              )}
            </div>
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
              <label className="block text-xs font-medium text-slate-600 mb-1">Perangkat Daerah (SKPD / OPD)</label>
              <select
                value={profile.role === 'opd' ? profile.kodeOpd : kodeOpd}
                disabled={profile.role === 'opd'}
                onChange={(e) => setKodeOpd(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg disabled:bg-slate-100 focus:outline-none focus:border-blue-600"
              >
                {profile.role !== 'opd' && <option value="">Semua Perangkat Daerah (Lintas SKPD)</option>}
                {opdList.map((o) => (
                  <option key={o.id} value={o.kodeOpd}>
                    {o.kodeOpd} - {o.namaOpd}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] text-slate-500">
              Data penandatangan otomatis diambil dari profil masing-masing peran (Jabatan, Unit Kerja, Nama Lengkap, Pangkat/Golongan, dan NIP). Kolom di bawah bersifat opsional untuk penyesuaian nama secara manual.
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              <input
                type="text"
                value={ttdOpd}
                onChange={(e) => setTtdOpd(e.target.value)}
                placeholder="Penyesuaian Penandatangan Perangkat Daerah (Opsional)"
                className="px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
              />
              <input
                type="text"
                value={ttdPerbend}
                onChange={(e) => setTtdPerbend(e.target.value)}
                placeholder="Penyesuaian Penandatangan Perbendaharaan (Opsional)"
                className="px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
              />
              <input
                type="text"
                value={ttdKasda}
                onChange={(e) => setTtdKasda(e.target.value)}
                placeholder="Penyesuaian Penandatangan Kas Daerah (Opsional)"
                className="px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          {/* Period completeness warning */}
          {totalInPeriod === 0 ? (
            <div className="flex items-start gap-2.5 px-4 py-3 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-600">
              <AlertCircle className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
              <span>Belum ada data transaksi realisasi pada periode dan Perangkat Daerah yang dipilih.</span>
            </div>
          ) : (missingRoleWarnings.length > 0 || pendingRekonCount > 0) ? (
            <div className="flex items-start gap-2.5 px-4 py-3 rounded-lg border border-amber-300 bg-amber-50 text-xs text-amber-900 space-y-1">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                {missingRoleWarnings.length > 0 && (
                  <div>
                    <strong>Berita Acara Rekonsiliasi belum dapat dibuat.</strong> Masih ada transaksi pada periode yang dipilih yang belum selesai diisi oleh peran:{' '}
                    <strong>{missingRoleWarnings.map((m) => `${m.role} (${m.count} transaksi)`).join(', ')}</strong>.
                  </div>
                )}
                {pendingRekonCount > 0 && (
                  <div>
                    Masih terdapat <strong>{pendingRekonCount} transaksi selisih</strong> pada periode ini yang belum selesai direkonsiliasi dan disetujui oleh peran:{' '}
                    <strong>{pendingRekonRoleWarnings.join(', ')}</strong>.
                  </div>
                )}
                <div className="text-[11px] text-amber-800 tabular-nums">
                  Kelengkapan pengisian periode ini ({totalInPeriod} transaksi): Perangkat Daerah ({filledOpdCount}/{totalInPeriod}) · Perbendaharaan ({filledPerbendCount}/{totalInPeriod}) · Kas Daerah ({filledKasdaCount}/{totalInPeriod})
                </div>
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
              placeholder="Catatan Berita Acara Rekonsiliasi (opsional)"
              className="flex-1 min-w-[240px] px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
            />
            <button
              type="button"
              disabled={busy || candidateRows.length === 0 || !isPeriodComplete}
              onClick={handleGenerate}
              className="inline-flex items-center gap-2 px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <FileCheck2 className="w-4 h-4" />
              {busy ? 'Membuat Berita Acara...' : 'Buat Berita Acara Rekonsiliasi'}
            </button>
          </div>
        </div>
      )}

      {/* Archive & Trash Workspace */}
      <div className="no-print bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Arsip dan Pengelolaan Berita Acara Rekonsiliasi</h2>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Penghapusan draf dapat diusulkan oleh Perangkat Daerah, Perbendaharaan, atau Kas Daerah dan hanya berlaku apabila disetujui ketiganya.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setArchiveTab('AKTIF')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                archiveTab === 'AKTIF' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Berita Acara Aktif ({activeBas.length})
            </button>
            <button
              type="button"
              onClick={() => setArchiveTab('USULAN')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                archiveTab === 'USULAN' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Usulan Penghapusan Draf ({pendingDeleteBas.length})
            </button>
            <button
              type="button"
              onClick={() => setArchiveTab('TERHAPUS')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                archiveTab === 'TERHAPUS' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Arsip Draf Terhapus ({deletedBas.length})
            </button>
          </div>
        </div>

        {displayedBas.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            {archiveTab === 'AKTIF' && 'Belum ada Berita Acara Rekonsiliasi yang aktif.'}
            {archiveTab === 'USULAN' && 'Tidak ada draf Berita Acara Rekonsiliasi yang sedang diusulkan untuk dihapus.'}
            {archiveTab === 'TERHAPUS' && 'Belum ada draf Berita Acara Rekonsiliasi yang dihapus.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {displayedBas.map((ba) => {
              const approvals = Array.isArray(ba.hapusPersetujuanRoles) ? ba.hapusPersetujuanRoles : [];
              const hasProposal = ba.statusBa === 'DRAFT' && !!ba.hapusDiusulkanOlehRole;
              const roleApproved = canCreate && approvals.includes(profile.role);

              const sahApprovals = Array.isArray(ba.sahPersetujuanRoles) ? ba.sahPersetujuanRoles : [];
              const hasSahProposal = ba.statusBa === 'DRAFT' && sahApprovals.length > 0;
              const roleSahApproved = canCreate && sahApprovals.includes(profile.role);

              const isProposingThis = deleteTargetBaId === ba.id;
              const statusLabel = ba.statusBa === 'FINAL' ? 'Disahkan (Final)' : ba.statusBa === 'DIHAPUS' ? 'Dihapus' : 'Draf';

              return (
                <div key={ba.id} className="px-6 py-4 space-y-3 hover:bg-slate-50/70">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-slate-900">{ba.nomorBa}</span>
                        <span className="text-slate-300">·</span>
                        <span
                          className={`text-xs font-semibold ${
                            ba.statusBa === 'FINAL'
                              ? 'text-emerald-700'
                              : ba.statusBa === 'DIHAPUS'
                                ? 'text-red-700'
                                : 'text-amber-700'
                          }`}
                        >
                          {statusLabel}
                        </span>
                        {hasSahProposal && (
                          <>
                            <span className="text-slate-300">·</span>
                            <span className="text-xs font-medium text-emerald-700 tabular-nums">
                              Pengesahan ({sahApprovals.length}/3 menyetujui)
                            </span>
                          </>
                        )}
                        {hasProposal && (
                          <>
                            <span className="text-slate-300">·</span>
                            <span className="text-xs font-medium text-red-700 tabular-nums">
                              Usulan Penghapusan ({approvals.length}/3 menyetujui)
                            </span>
                          </>
                        )}
                      </div>
                      <div className="text-xs text-slate-600">{ba.judul}</div>
                      <div className="text-[11px] text-slate-500 tabular-nums">
                        {formatDateIndo(ba.tanggalBa)} · {ba.jumlahBaris} baris ({ba.jumlahSamaOtomatis} otomatis, {ba.jumlahSelisih} rekonsiliasi) · {formatRupiah(ba.totalNilai)}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleOpenPreview(ba)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 hover:bg-slate-100 rounded-lg text-slate-700 cursor-pointer whitespace-nowrap"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        {ba.statusBa === 'DIHAPUS' ? 'Lihat Rincian' : 'Lihat / Cetak'}
                      </button>

                      {ba.statusBa !== 'DIHAPUS' && (
                        <button
                          type="button"
                          disabled={busyBaId === `dl_${ba.id}`}
                          onClick={() => void handleDownloadExcel(ba)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 hover:bg-slate-100 disabled:opacity-50 rounded-lg text-slate-700 cursor-pointer whitespace-nowrap"
                        >
                          <Download className="w-3.5 h-3.5" />
                          {busyBaId === `dl_${ba.id}` ? 'Mengunduh...' : 'Ekspor Excel'}
                        </button>
                      )}

                      {canCreate && ba.statusBa === 'DRAFT' && (
                        <>
                          {!roleSahApproved ? (
                            <button
                              type="button"
                              disabled={busyBaId === `fin_${ba.id}` || hasProposal}
                              onClick={() => void handleFinalize(ba)}
                              title={hasProposal ? 'Batalkan usulan penghapusan terlebih dahulu sebelum mengesahkan' : undefined}
                              className="px-3 py-1.5 text-xs font-medium bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-lg cursor-pointer whitespace-nowrap"
                            >
                              {busyBaId === `fin_${ba.id}`
                                ? 'Memproses...'
                                : hasSahProposal
                                  ? `Setujui Pengesahan (${sahApprovals.length}/3)`
                                  : 'Ajukan / Setujui Pengesahan'}
                            </button>
                          ) : (
                            <span className="px-2.5 py-1.5 text-xs font-medium bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg whitespace-nowrap tabular-nums">
                              Menunggu Peran Lain ({sahApprovals.length}/3)
                            </span>
                          )}

                          {!hasProposal && (
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteTargetBaId(isProposingThis ? null : ba.id);
                                setDeleteReason('');
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-red-200 text-red-700 hover:bg-red-50 rounded-lg cursor-pointer whitespace-nowrap"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Usulkan Hapus
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Active 3-Role Finalization Consensus Bar */}
                  {hasSahProposal && (
                    <div className="bg-emerald-50/70 border border-emerald-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="space-y-1">
                        <div className="font-semibold text-emerald-900">
                          Pengesahan Berita Acara Rekonsiliasi ({sahApprovals.length}/3 menyetujui)
                          {ba.sahDiusulkanOlehName ? ` · Diprakarsai oleh ${ba.sahDiusulkanOlehName}` : ''}
                        </div>
                        <div className="text-[11px] text-emerald-800 tabular-nums">
                          Persetujuan: Perangkat Daerah ({sahApprovals.includes('opd') ? 'Setuju' : 'Menunggu'}) · Perbendaharaan ({sahApprovals.includes('perbend') ? 'Setuju' : 'Menunggu'}) · Kas Daerah ({sahApprovals.includes('kasda') ? 'Setuju' : 'Menunggu'})
                        </div>
                      </div>

                      {canCreate && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {!roleSahApproved && !hasProposal && (
                            <button
                              type="button"
                              disabled={busyBaId === `fin_${ba.id}`}
                              onClick={() => void handleFinalize(ba)}
                              className="px-3 py-1.5 text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-md cursor-pointer whitespace-nowrap"
                            >
                              {busyBaId === `fin_${ba.id}` ? 'Memproses...' : `Setujui Pengesahan (${sahApprovals.length}/3)`}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyBaId === `rfin_${ba.id}`}
                            onClick={() => void handleRejectFinalize(ba)}
                            className="px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 rounded-md cursor-pointer whitespace-nowrap"
                          >
                            {busyBaId === `rfin_${ba.id}` ? 'Membatalkan...' : 'Batalkan Pengesahan'}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Inline Delete Proposal Form */}
                  {isProposingThis && canCreate && ba.statusBa === 'DRAFT' && !hasProposal && (
                    <div className="bg-red-50/60 border border-red-200 rounded-lg p-3 flex flex-wrap items-center gap-2.5">
                      <input
                        type="text"
                        value={deleteReason}
                        onChange={(e) => setDeleteReason(e.target.value)}
                        placeholder="Tuliskan alasan penghapusan draf Berita Acara (wajib)..."
                        className="flex-1 min-w-[240px] px-3 py-1.5 text-xs bg-white border border-red-200 rounded-md focus:outline-none focus:border-red-600"
                      />
                      <button
                        type="button"
                        disabled={busyBaId === `pdel_${ba.id}`}
                        onClick={() => void handleProposeDelete(ba)}
                        className="px-3 py-1.5 text-xs font-medium bg-red-700 hover:bg-red-800 disabled:opacity-50 text-white rounded-md cursor-pointer whitespace-nowrap"
                      >
                        {busyBaId === `pdel_${ba.id}` ? 'Mengirim...' : 'Kirim Usulan Hapus'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteTargetBaId(null);
                          setDeleteReason('');
                        }}
                        className="px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 rounded-md cursor-pointer"
                      >
                        Batal
                      </button>
                    </div>
                  )}

                  {/* Active 3-Role Deletion Consensus Bar */}
                  {hasProposal && (
                    <div className="bg-amber-50/70 border border-amber-200 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="space-y-1">
                        <div className="font-semibold text-amber-900">
                          Usulan Penghapusan Draf oleh {ba.hapusDiusulkanOlehName || ba.hapusDiusulkanOlehRole?.toUpperCase()}
                        </div>
                        <div className="text-slate-700">Alasan: {ba.hapusAlasan}</div>
                        <div className="text-[11px] text-slate-600 tabular-nums">
                          Persetujuan: Perangkat Daerah ({approvals.includes('opd') ? 'Setuju' : 'Menunggu'}) · Perbendaharaan ({approvals.includes('perbend') ? 'Setuju' : 'Menunggu'}) · Kas Daerah ({approvals.includes('kasda') ? 'Setuju' : 'Menunggu'})
                        </div>
                      </div>

                      {canCreate && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {!roleApproved ? (
                            <button
                              type="button"
                              disabled={busyBaId === `adel_${ba.id}`}
                              onClick={() => void handleApproveDelete(ba)}
                              className="px-3 py-1.5 text-xs font-semibold bg-red-700 hover:bg-red-800 disabled:opacity-50 text-white rounded-md cursor-pointer whitespace-nowrap"
                            >
                              {busyBaId === `adel_${ba.id}` ? 'Memproses...' : `Setujui Penghapusan (${approvals.length}/3)`}
                            </button>
                          ) : (
                            <span className="text-[11px] font-medium text-amber-800">
                              Peran Anda sudah menyetujui ({approvals.length}/3)
                            </span>
                          )}
                          <button
                            type="button"
                            disabled={busyBaId === `rdel_${ba.id}`}
                            onClick={() => void handleRejectDelete(ba)}
                            className="px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 rounded-md cursor-pointer whitespace-nowrap"
                          >
                            {busyBaId === `rdel_${ba.id}` ? 'Membatalkan...' : 'Tolak / Batalkan'}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Deleted Archive Metadata */}
                  {ba.statusBa === 'DIHAPUS' && (
                    <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-600 space-y-0.5">
                      <div>
                        <strong className="text-slate-800">{ba.deletedBySummary || 'Dihapus atas persetujuan tiga pihak'}</strong>
                        {ba.deletedAt ? ` · ${formatDateTimeIndo(ba.deletedAt)}` : ''}
                      </div>
                      {ba.hapusDiusulkanOlehName && (
                        <div>
                          Pengusul: {ba.hapusDiusulkanOlehName} · Alasan: {ba.hapusAlasan || '-'}
                        </div>
                      )}
                      <div className="text-[11px] text-emerald-700 font-medium">
                        Seluruh transaksi dari draf ini telah dilepaskan dan dapat dibuatkan Berita Acara Rekonsiliasi baru.
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Printable BA Rekon Sheet */}
      {previewBa && (() => {
        const previewTotal = previewItems.reduce((sum, it) => sum + (Number(it.nilaiRealisasi) || 0), 0);
        const signerCards = [
          {
            key: 'opd' as const,
            jabatan: previewBa.signers?.opd?.jabatan || 'Perwakilan Perangkat Daerah',
            unitKerja: previewBa.signers?.opd?.unitKerja || previewBa.namaOpd || previewBa.kodeOpd || 'Perangkat Daerah (SKPD / OPD)',
            nama: previewBa.signers?.opd?.nama || previewBa.penandatanganOpd || '',
            pangkat: previewBa.signers?.opd?.pangkatGolongan || '',
            nip: previewBa.signers?.opd?.nip || '',
          },
          {
            key: 'perbend' as const,
            jabatan: previewBa.signers?.perbend?.jabatan || 'Pejabat Perbendaharaan',
            unitKerja: previewBa.signers?.perbend?.unitKerja || 'Bidang Perbendaharaan',
            nama: previewBa.signers?.perbend?.nama || previewBa.penandatanganPerbend || '',
            pangkat: previewBa.signers?.perbend?.pangkatGolongan || '',
            nip: previewBa.signers?.perbend?.nip || '',
          },
          {
            key: 'kasda' as const,
            jabatan: previewBa.signers?.kasda?.jabatan || 'Pejabat Kas Daerah',
            unitKerja: previewBa.signers?.kasda?.unitKerja || 'Kas Daerah',
            nama: previewBa.signers?.kasda?.nama || previewBa.penandatanganKasda || '',
            pangkat: previewBa.signers?.kasda?.pangkatGolongan || '',
            nip: previewBa.signers?.kasda?.nip || '',
          },
        ];

        return (
          <div className="print-sheet bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-5">
            <div className="no-print flex items-center justify-between gap-4 pb-4 border-b border-slate-200">
              <span className="text-xs font-medium text-slate-500">
                {previewBa.statusBa === 'DIHAPUS'
                  ? 'Arsip Rincian Draf Berita Acara yang Telah Dihapus'
                  : 'Pratinjau Cetak Resmi (Disarankan Kertas A4 Lanskap)'}
              </span>
              <div className="flex items-center gap-2">
                {previewBa.statusBa !== 'DIHAPUS' && (
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-lg cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Cetak / Simpan PDF
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewBa(null)}
                  className="px-3 py-1.5 border border-slate-300 hover:bg-slate-50 text-xs font-medium rounded-lg cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>

            {previewBa.statusBa === 'DIHAPUS' && (
              <div className="bg-red-50 border border-red-200 rounded-lg px-4 py-2.5 text-xs text-red-800">
                <strong>Draf Berita Acara Dihapus:</strong> {previewBa.deletedBySummary || 'Disetujui Tiga Pihak'} · Alasan: {previewBa.hapusAlasan || '-'}
              </div>
            )}

            <div className="text-center space-y-1 border-b-2 border-slate-900 pb-4">
              <h2 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 uppercase">
                Berita Acara Rekonsiliasi Sumber Dana Realisasi APBD
              </h2>
              <div className="font-mono text-xs sm:text-sm font-semibold text-slate-800">
                Nomor: {previewBa.nomorBa}
              </div>
              <div className="text-xs text-slate-700 font-medium">
                Periode: {previewBa.bulan} {previewBa.tahun} · Perangkat Daerah: {previewBa.namaOpd || 'Semua Perangkat Daerah (Lintas SKPD)'}
              </div>
              <div className="text-[10px] text-slate-500">
                CERMAT CLOUD (Cek dan Rekonsiliasi Manajemen Transaksi Berbasis Cloud) · © lenrong_ganteng
              </div>
            </div>

            <p className="text-xs sm:text-sm text-slate-700 leading-relaxed text-justify">
              Pada tanggal <strong>{formatDateIndo(previewBa.tanggalBa)}</strong>, telah dilaksanakan rekonsiliasi sumber dana realisasi belanja Surat Perintah Pencairan Dana (SP2D) pada{' '}
              <strong>{previewBa.namaOpd || 'Semua Perangkat Daerah (Lintas SKPD)'}</strong> untuk periode <strong>{previewBa.bulan} {previewBa.tahun}</strong> sebanyak{' '}
              <strong>{previewBa.jumlahBaris}</strong> baris transaksi dengan total nilai <strong>{formatRupiah(previewBa.totalNilai)}</strong>, terdiri atas{' '}
              <strong>{previewBa.jumlahSamaOtomatis}</strong> baris sepakat otomatis dan <strong>{previewBa.jumlahSelisih}</strong> baris hasil rekonsiliasi kesepakatan 3 (tiga) pihak. Seluruh isian awal Perangkat Daerah, Perbendaharaan, dan Kas Daerah tetap tersimpan sebagai jejak audit.
            </p>

            {loadingPreview ? (
              <div className="text-xs text-slate-500 py-4">Memuat lampiran rincian SP2D...</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-[11px] border-collapse border border-slate-400">
                  <thead className="bg-slate-100 text-slate-900">
                    <tr>
                      <th className="border border-slate-400 px-2 py-2 text-center w-8">No.</th>
                      <th className="border border-slate-400 px-2 py-2 text-left min-w-[165px]">Nomor &amp; Tanggal SP2D / SPM</th>
                      <th className="border border-slate-400 px-2 py-2 text-left min-w-[210px]">Sub Kegiatan &amp; Rekening</th>
                      <th className="border border-slate-400 px-2 py-2 text-left min-w-[180px]">Keterangan Dokumen</th>
                      <th className="border border-slate-400 px-2 py-2 text-right whitespace-nowrap">Nilai Realisasi</th>
                      <th className="border border-slate-400 px-2 py-2 text-left min-w-[100px]">DPA</th>
                      <th className="border border-slate-400 px-2 py-2 text-left min-w-[105px]">Perangkat Daerah</th>
                      <th className="border border-slate-400 px-2 py-2 text-left min-w-[105px]">Perbendaharaan</th>
                      <th className="border border-slate-400 px-2 py-2 text-left min-w-[105px]">Kas Daerah</th>
                      <th className="border border-slate-400 px-2 py-2 text-left min-w-[115px]">Keputusan Final</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewItems.map((it, idx) => (
                      <tr key={it.id} className="align-top">
                        <td className="border border-slate-300 px-2 py-1.5 text-center tabular-nums">{idx + 1}</td>
                        <td className="border border-slate-300 px-2 py-1.5 space-y-0.5">
                          <div className="font-mono font-medium text-slate-900 break-all">{it.noSp2d}</div>
                          <div className="text-[10px] text-slate-600">
                            Tanggal SP2D: {it.tanggalSp2d ? formatDateIndo(it.tanggalSp2d) : '-'}
                          </div>
                          {it.tanggalTransfer && it.tanggalTransfer !== it.tanggalSp2d && (
                            <div className="text-[10px] text-slate-500">
                              Tanggal Transfer: {formatDateIndo(it.tanggalTransfer)}
                            </div>
                          )}
                          {(it.noSpm || it.tanggalSpm) && (
                            <div className="text-[10px] text-slate-600 pt-0.5 border-t border-slate-200/70">
                              <span className="font-mono">SPM: {it.noSpm || '-'}</span>
                              {it.tanggalSpm ? ` (${formatDateIndo(it.tanggalSpm)})` : ''}
                            </div>
                          )}
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5 space-y-0.5">
                          {!previewBa.kodeOpd && it.namaOpd && (
                            <div className="text-[10px] font-semibold text-blue-800">{it.namaOpd}</div>
                          )}
                          <div className="font-medium text-slate-900 leading-snug">
                            <span className="font-mono">{it.kodeSubKeg}</span> {it.namaSubKeg}
                          </div>
                          <div className="text-[10px] text-slate-600 leading-snug">
                            <span className="font-mono">{it.kodeAkun}</span> {it.namaAkun}
                          </div>
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5 text-slate-700 leading-snug">
                          {it.uraian || '-'}
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5 text-right font-mono tabular-nums whitespace-nowrap font-medium text-slate-900">
                          {formatRupiah(it.nilaiRealisasi)}
                        </td>
                        <td className="border border-slate-300 px-2 py-1.5 text-slate-700">{it.dpaSumberDana || '-'}</td>
                        <td className="border border-slate-300 px-2 py-1.5 text-slate-700">{it.sumberDanaOpd || '-'}</td>
                        <td className="border border-slate-300 px-2 py-1.5 text-slate-700">{it.sumberDanaPerbend || '-'}</td>
                        <td className="border border-slate-300 px-2 py-1.5 text-slate-700">{it.sumberDanaKasda || '-'}</td>
                        <td className="border border-slate-300 px-2 py-1.5 font-semibold text-slate-900">
                          {it.sumberDanaFinal}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-50 font-semibold text-slate-900">
                      <td colSpan={4} className="border border-slate-400 px-2 py-2 text-right uppercase tracking-wide">
                        Jumlah Total Realisasi
                      </td>
                      <td className="border border-slate-400 px-2 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatRupiah(previewTotal || previewBa.totalNilai)}
                      </td>
                      <td colSpan={5} className="border border-slate-400 px-2 py-2 text-left text-[10px] font-normal text-slate-600">
                        Total {previewItems.length} transaksi telah direkonsiliasi final
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}

            {previewBa.catatan && (
              <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                <strong>Catatan:</strong> {previewBa.catatan}
              </div>
            )}

            <div className="print-break-avoid grid grid-cols-1 sm:grid-cols-3 gap-6 pt-6 text-center text-xs text-slate-900">
              {signerCards.map((s) => (
                <div key={s.key} className="flex flex-col items-center justify-between min-h-[155px] px-2">
                  <div className="space-y-0.5 leading-snug">
                    <div className="font-bold text-slate-900">{s.jabatan}</div>
                    <div className="text-[11px] font-medium text-slate-700">{s.unitKerja}</div>
                  </div>
                  <div className="h-14" aria-hidden="true" />
                  <div className="w-full space-y-0.5 leading-snug">
                    <div className="font-bold underline underline-offset-2 text-slate-900">
                      {s.nama || '________________________'}
                    </div>
                    {s.pangkat && <div className="text-[11px] text-slate-700">{s.pangkat}</div>}
                    <div className="text-[11px] font-mono text-slate-700">
                      NIP. {s.nip || '________________________'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
