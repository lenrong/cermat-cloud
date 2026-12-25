import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Scale,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { MONTHS, type MasterSumberDana, type RealisasiItem, type UserProfile } from '../types';
import { formatRupiah } from '../lib/reconcile';

const TRI_ROLES = ['opd', 'perbend', 'kasda'] as const;
type TriRole = (typeof TRI_ROLES)[number];

const TRI_ROLE_SHORT: Record<TriRole, string> = {
  opd: 'Perangkat Daerah',
  perbend: 'Perbendaharaan',
  kasda: 'Kas Daerah',
};

function formatDateIndo(iso?: string): string {
  if (!iso) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!m) return iso;
  const bulanNama = MONTHS[Number(m[2]) - 1];
  return bulanNama ? `${Number(m[3])} ${bulanNama} ${m[1]}` : iso;
}

interface RekonsiliasiViewProps {
  profile: UserProfile;
  realisasi: RealisasiItem[];
  masterSources: MasterSumberDana[];
  onPropose: (ids: string[], finalSumberDana: string, catatan: string) => Promise<{ proposedCount: number }>;
  onApprove: (ids: string[]) => Promise<{ approvedCount: number; finalizedCount: number; autoBaCount: number }>;
  onReject: (ids: string[], catatan: string) => Promise<{ rejectedCount: number }>;
}

interface MonthlyGroup {
  key: string;
  tahun: number;
  bulanIndex: number;
  bulan: string;
  kodeOpd: string;
  namaOpd: string;
  rows: RealisasiItem[];
  totalNilai: number;
  unproposedIds: string[];
  awaitingMyApprovalIds: string[];
  waitingOthersCount: number;
}

export function RekonsiliasiView({
  profile,
  realisasi,
  masterSources,
  onPropose,
  onApprove,
  onReject,
}: RekonsiliasiViewProps) {
  const [filterMode, setFilterMode] = useState<'PERLU_REKON' | 'FINAL_REKON'>('PERLU_REKON');
  const [tahunFilter, setTahunFilter] = useState<string>('ALL');
  const [bulanFilter, setBulanFilter] = useState<string>('ALL');
  const [opdFilter, setOpdFilter] = useState<string>('ALL');
  const [subFilter, setSubFilter] = useState<'ALL' | 'UNPROPOSED' | 'NEED_MY_APPROVAL' | 'WAITING_OTHERS'>('ALL');

  const [selectedFinal, setSelectedFinal] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [rejectOpenId, setRejectOpenId] = useState<string | null>(null);
  const [rejectNotes, setRejectNotes] = useState<Record<string, string>>({});
  const [counterOpenId, setCounterOpenId] = useState<string | null>(null);

  const [bulkOpenKey, setBulkOpenKey] = useState<string | null>(null);
  const [bulkSource, setBulkSource] = useState<Record<string, string>>({});
  const [bulkNote, setBulkNote] = useState<Record<string, string>>({});

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const isTriRole = profile.role === 'opd' || profile.role === 'perbend' || profile.role === 'kasda';
  const myRole: TriRole | null = isTriRole ? (profile.role as TriRole) : null;
  const GROUPS_PER_PAGE = 6;

  useEffect(() => {
    setPage(1);
  }, [filterMode, tahunFilter, bulanFilter, opdFilter, subFilter]);

  const tahunOptions = useMemo(() => {
    const set = new Set<number>();
    for (const r of realisasi) {
      if (r.statusRekon !== 'PERLU_REKON' && r.statusRekon !== 'FINAL_REKON') continue;
      if (r.tahun) set.add(r.tahun);
    }
    return Array.from(set).sort((a, b) => b - a);
  }, [realisasi]);

  const allMasterNames = useMemo(
    () => Array.from(new Set(masterSources.map((m) => m.namaSumber))).sort((a, b) => a.localeCompare(b)),
    [masterSources],
  );

  const yearScopedRealisasi = useMemo(
    () => (tahunFilter === 'ALL' ? realisasi : realisasi.filter((r) => String(r.tahun) === tahunFilter)),
    [realisasi, tahunFilter],
  );

  const monthOptions = useMemo(() => {
    const map = new Map<string, { key: string; label: string; tahun: number; bulanIndex: number }>();
    for (const r of yearScopedRealisasi) {
      if (r.statusRekon !== 'PERLU_REKON' && r.statusRekon !== 'FINAL_REKON') continue;
      const key = `${r.tahun}-${String(r.bulanIndex).padStart(2, '0')}`;
      if (!map.has(key)) {
        map.set(key, { key, label: `${r.bulan} ${r.tahun}`, tahun: r.tahun, bulanIndex: r.bulanIndex });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.tahun - b.tahun || a.bulanIndex - b.bulanIndex);
  }, [yearScopedRealisasi]);

  const opdOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of yearScopedRealisasi) {
      if (r.statusRekon !== 'PERLU_REKON' && r.statusRekon !== 'FINAL_REKON') continue;
      if (!map.has(r.kodeOpd)) map.set(r.kodeOpd, r.namaOpd || r.kodeOpd);
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [yearScopedRealisasi]);

  const perluCount = useMemo(
    () => yearScopedRealisasi.filter((r) => r.statusRekon === 'PERLU_REKON').length,
    [yearScopedRealisasi],
  );
  const resolvedCount = useMemo(
    () => yearScopedRealisasi.filter((r) => r.statusRekon === 'FINAL_REKON').length,
    [yearScopedRealisasi],
  );

  const filteredRows = useMemo(() => {
    return yearScopedRealisasi.filter((r) => {
      if (r.statusRekon !== filterMode) return false;
      if (bulanFilter !== 'ALL') {
        const key = `${r.tahun}-${String(r.bulanIndex).padStart(2, '0')}`;
        if (key !== bulanFilter) return false;
      }
      if (opdFilter !== 'ALL' && r.kodeOpd !== opdFilter) return false;

      if (filterMode === 'PERLU_REKON' && subFilter !== 'ALL') {
        const hasProposal = !!r.usulanSumberDana;
        const approvals = Array.isArray(r.persetujuanRoles) ? r.persetujuanRoles : [];
        const myApproved = myRole ? approvals.includes(myRole) : false;
        if (subFilter === 'UNPROPOSED' && hasProposal) return false;
        if (subFilter === 'NEED_MY_APPROVAL' && (!hasProposal || myApproved)) return false;
        if (subFilter === 'WAITING_OTHERS' && (!hasProposal || !myApproved)) return false;
      }
      return true;
    });
  }, [yearScopedRealisasi, filterMode, bulanFilter, opdFilter, subFilter, myRole]);

  // Group all transactions by (Bulan Tahun + SKPD) automatically
  const groups = useMemo<MonthlyGroup[]>(() => {
    const map = new Map<string, MonthlyGroup>();
    for (const r of filteredRows) {
      const key = `${r.tahun}-${String(r.bulanIndex).padStart(2, '0')}|${r.kodeOpd}`;
      let g = map.get(key);
      if (!g) {
        g = {
          key,
          tahun: r.tahun,
          bulanIndex: r.bulanIndex,
          bulan: r.bulan,
          kodeOpd: r.kodeOpd,
          namaOpd: r.namaOpd || r.kodeOpd,
          rows: [],
          totalNilai: 0,
          unproposedIds: [],
          awaitingMyApprovalIds: [],
          waitingOthersCount: 0,
        };
        map.set(key, g);
      }
      g.rows.push(r);
      g.totalNilai += Number(r.nilaiRealisasi) || 0;
      const hasProposal = !!r.usulanSumberDana;
      const approvals = Array.isArray(r.persetujuanRoles) ? r.persetujuanRoles : [];
      if (!hasProposal) {
        g.unproposedIds.push(r.id);
      } else if (myRole && !approvals.includes(myRole)) {
        g.awaitingMyApprovalIds.push(r.id);
      } else {
        g.waitingOthersCount++;
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => a.tahun - b.tahun || a.bulanIndex - b.bulanIndex || a.namaOpd.localeCompare(b.namaOpd),
    );
  }, [filteredRows, myRole]);

  async function handlePropose(ids: string[], finalVal: string, alasan: string, key: string, resetBulk = false) {
    if (!finalVal) {
      setFeedback({ type: 'err', text: 'Pilih sumber dana final yang akan diusulkan.' });
      return;
    }
    if (!alasan.trim()) {
      setFeedback({ type: 'err', text: 'Isi alasan / dasar usulan sumber dana final.' });
      return;
    }
    setBusyKey(key);
    setFeedback(null);
    try {
      const res = await onPropose(ids, finalVal, alasan.trim());
      setCounterOpenId(null);
      if (resetBulk) setBulkOpenKey(null);
      setFeedback({
        type: 'ok',
        text: `Usulan "${finalVal}" diajukan untuk ${res.proposedCount} transaksi. Menunggu persetujuan dua peran lainnya.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal mengajukan usulan.' });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleApprove(ids: string[], key: string) {
    setBusyKey(key);
    setFeedback(null);
    try {
      const res = await onApprove(ids);
      const parts = [`${res.approvedCount} usulan disetujui`];
      if (res.finalizedCount > 0) parts.push(`${res.finalizedCount} transaksi Final (kesepakatan tiga pihak)`);
      if (res.autoBaCount > 0) parts.push(`${res.autoBaCount} Berita Acara Rekonsiliasi bulanan Perangkat Daerah terbentuk otomatis`);
      setFeedback({ type: 'ok', text: `${parts.join(' · ')}.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menyetujui usulan.' });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleReject(ids: string[], alasan: string, key: string) {
    if (!alasan.trim()) {
      setFeedback({ type: 'err', text: 'Alasan penolakan usulan wajib diisi.' });
      return;
    }
    setBusyKey(key);
    setFeedback(null);
    try {
      const res = await onReject(ids, alasan.trim());
      setRejectOpenId(null);
      setFeedback({
        type: 'ok',
        text: `${res.rejectedCount} usulan ditolak dan dikembalikan untuk pengajuan ulang.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menolak usulan.' });
    } finally {
      setBusyKey(null);
    }
  }

  const totalPages = Math.max(1, Math.ceil(groups.length / GROUPS_PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * GROUPS_PER_PAGE;
  const pageGroups = groups.slice(startIdx, startIdx + GROUPS_PER_PAGE);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Dikelompokkan otomatis per Bulan dan Perangkat Daerah · Satu pengusul serta persetujuan dua peran lainnya · Tanpa campur tangan Administrator
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
            Rekonsiliasi Tiga Pihak
          </h1>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setFilterMode('PERLU_REKON')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              filterMode === 'PERLU_REKON' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Perlu Rekonsiliasi ({perluCount})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('FINAL_REKON')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              filterMode === 'FINAL_REKON' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Selesai Rekonsiliasi ({resolvedCount})
          </button>
        </div>
      </div>

      {!isTriRole && (
        <div className="flex items-start gap-2.5 px-4 py-3 bg-slate-100 border border-slate-300 rounded-xl text-xs text-slate-700">
          <ShieldAlert className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
          <span>
            <strong>Mode Pemantauan Administrator:</strong> Administrator Sistem tidak dapat mengajukan, menyetujui, menolak, atau menetapkan sumber dana final. Seluruh keputusan rekonsiliasi dilakukan sepenuhnya oleh <strong>Perangkat Daerah (SKPD/OPD)</strong>, <strong>Perbendaharaan</strong>, dan <strong>Kas Daerah</strong>.
          </span>
        </div>
      )}

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center gap-2.5">
        {tahunOptions.length > 0 && (
          <select
            value={tahunFilter}
            onChange={(e) => {
              setTahunFilter(e.target.value);
              setBulanFilter('ALL');
            }}
            className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg"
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
          value={bulanFilter}
          onChange={(e) => setBulanFilter(e.target.value)}
          className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg"
        >
          <option value="ALL">Semua Bulan</option>
          {monthOptions.map((m) => (
            <option key={m.key} value={m.key}>
              {m.label}
            </option>
          ))}
        </select>

        {profile.role !== 'opd' && (
          <select
            value={opdFilter}
            onChange={(e) => setOpdFilter(e.target.value)}
            className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg max-w-[300px]"
          >
            <option value="ALL">Semua Perangkat Daerah</option>
            {opdOptions.map(([kode, nama]) => (
              <option key={kode} value={kode}>
                {nama}
              </option>
            ))}
          </select>
        )}

        {filterMode === 'PERLU_REKON' && isTriRole && (
          <select
            value={subFilter}
            onChange={(e) => setSubFilter(e.target.value as typeof subFilter)}
            className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg"
          >
            <option value="ALL">Semua Status Usulan</option>
            <option value="UNPROPOSED">Belum Diusulkan</option>
            <option value="NEED_MY_APPROVAL">Menunggu Persetujuan {TRI_ROLE_SHORT[myRole!]}</option>
            <option value="WAITING_OTHERS">Menunggu Dua Peran Lainnya</option>
          </select>
        )}

        <span className="ml-auto text-xs text-slate-500 tabular-nums">
          {groups.length} kelompok (Bulan dan Perangkat Daerah) · {filteredRows.length} transaksi
        </span>
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2 px-4 py-3 rounded-lg border text-sm ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {feedback.type === 'ok' ? <Check className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {pageGroups.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <Scale className="w-7 h-7 text-slate-400 mx-auto" />
          <p className="text-sm font-medium text-slate-900">
            {filterMode === 'PERLU_REKON' ? 'Tidak ada selisih yang perlu direkonsiliasi' : 'Belum ada transaksi yang selesai direkonsiliasi'}
          </p>
          <p className="text-xs text-slate-500">
            {filterMode === 'PERLU_REKON'
              ? 'Seluruh transaksi yang berbeda antara Perangkat Daerah, Perbendaharaan, dan Kas Daerah otomatis dikelompokkan per bulan dan Perangkat Daerah di sini.'
              : 'Transaksi yang mencapai kesepakatan penuh (tiga dari tiga peran menyetujui) otomatis terkunci dan masuk ke Berita Acara Rekonsiliasi bulanan.'}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {pageGroups.map((g) => {
            const bulkOpen = bulkOpenKey === g.key;
            return (
              <section key={g.key} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                {/* Monthly SKPD Group Header */}
                <div className="bg-slate-900 text-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold">{g.bulan} {g.tahun}</span>
                      <span className="text-slate-500">·</span>
                      <span className="text-sm font-semibold text-blue-200 truncate">{g.namaOpd}</span>
                    </div>
                    <div className="text-[11px] text-slate-300 tabular-nums">
                      {g.rows.length} transaksi · {formatRupiah(g.totalNilai)}
                      {filterMode === 'PERLU_REKON' && (
                        <>
                          {' '}· {g.unproposedIds.length} belum diusulkan
                          {myRole ? ` · ${g.awaitingMyApprovalIds.length} menunggu persetujuan Anda` : ''}
                          {' '}· {g.waitingOthersCount} menunggu peran lain
                        </>
                      )}
                    </div>
                  </div>

                  {filterMode === 'PERLU_REKON' && isTriRole && (
                    <div className="flex flex-wrap items-center gap-2">
                      {g.awaitingMyApprovalIds.length > 0 && (
                        <button
                          type="button"
                          disabled={busyKey === `bulk_app_${g.key}`}
                          onClick={() => void handleApprove(g.awaitingMyApprovalIds, `bulk_app_${g.key}`)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {busyKey === `bulk_app_${g.key}`
                            ? 'Menyetujui...'
                            : `Setujui Semua (${g.awaitingMyApprovalIds.length})`}
                        </button>
                      )}
                      {g.unproposedIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setBulkOpenKey(bulkOpen ? null : g.key)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-700 hover:bg-slate-600 text-white text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap"
                        >
                          Usulkan Serentak ({g.unproposedIds.length})
                          {bulkOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Collapsible Bulk Proposal for this Month & SKPD */}
                {filterMode === 'PERLU_REKON' && isTriRole && bulkOpen && (
                  <div className="bg-blue-50 border-b border-blue-200 px-5 py-3 flex flex-wrap items-center gap-2.5">
                    <span className="text-xs font-semibold text-blue-900">
                      Usulkan 1 sumber dana untuk {g.unproposedIds.length} transaksi belum diusulkan:
                    </span>
                    <select
                      value={bulkSource[g.key] || ''}
                      onChange={(e) => setBulkSource((p) => ({ ...p, [g.key]: e.target.value }))}
                      className="min-w-[210px] px-2.5 py-1.5 text-xs bg-white border border-blue-300 rounded-lg"
                    >
                      <option value="">-- Pilih Sumber Dana --</option>
                      {allMasterNames.map((s) => (
                        <option key={`bk_${s}`} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={bulkNote[g.key] || ''}
                      onChange={(e) => setBulkNote((p) => ({ ...p, [g.key]: e.target.value }))}
                      placeholder="Alasan / dasar usulan serentak (wajib)"
                      className="flex-1 min-w-[200px] px-2.5 py-1.5 text-xs bg-white border border-blue-300 rounded-lg"
                    />
                    <button
                      type="button"
                      disabled={busyKey === `bulk_prop_${g.key}`}
                      onClick={() =>
                        void handlePropose(
                          g.unproposedIds,
                          bulkSource[g.key] || '',
                          bulkNote[g.key] || '',
                          `bulk_prop_${g.key}`,
                          true,
                        )
                      }
                      className="px-3.5 py-1.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-semibold rounded-lg cursor-pointer"
                    >
                      {busyKey === `bulk_prop_${g.key}` ? 'Mengajukan...' : 'Kirim Usulan Serentak'}
                    </button>
                  </div>
                )}

                {/* Rows inside this Monthly SKPD Group */}
                <div className="divide-y divide-slate-200">
                  {g.rows.map((r) => {
                    const approvals = Array.isArray(r.persetujuanRoles) ? r.persetujuanRoles : [];
                    const hasProposal = !!r.usulanSumberDana;
                    const myApproved = myRole ? approvals.includes(myRole) : false;
                    const extraSources = allMasterNames.filter((s) => !r.dpaSources.includes(s));
                    const missingRoles = TRI_ROLES.filter((tr) => !approvals.includes(tr));
                    const showProposalForm =
                      filterMode === 'PERLU_REKON' && isTriRole && (!hasProposal || counterOpenId === r.id);

                    return (
                      <div key={r.id} className="p-5 space-y-3.5">
                        <div className="flex flex-wrap items-start justify-between gap-4">
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-sm font-semibold text-slate-900">{r.noSp2d}</span>
                              <span className="text-slate-300">·</span>
                              <span className="text-xs text-slate-500">
                                Tanggal Transfer: <strong className="text-blue-800">{formatDateIndo(r.tanggalTransfer)}</strong>
                              </span>
                            </div>
                            <div className="text-xs text-slate-600">
                              {r.kodeSubKeg} {r.namaSubKeg} — {r.kodeAkun} {r.namaAkun}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
                              <span>Tanggal SP2D: <strong className="text-slate-700">{formatDateIndo(r.tanggalSp2d)}</strong></span>
                              <span>Nomor SPM: <strong className="font-mono text-slate-700">{r.noSpm || '—'}</strong></span>
                              <span>Tanggal SPM: <strong className="text-slate-700">{formatDateIndo(r.tanggalSpm)}</strong></span>
                            </div>
                            {r.uraian && (
                              <div className="text-xs text-slate-600">
                                <span className="text-slate-400">Keterangan Dokumen:</span> {r.uraian}
                              </div>
                            )}
                          </div>
                          <div className="text-right font-mono text-sm font-semibold text-slate-900 tabular-nums">
                            {formatRupiah(r.nilaiRealisasi)}
                          </div>
                        </div>

                        {/* Original Comparison Grid */}
                        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs">
                          <div>
                            <div className="text-slate-500">DPA Pembanding</div>
                            <div className="font-medium text-slate-700 mt-0.5">{r.dpaSumberDana || 'Tidak tercantum di DPA'}</div>
                          </div>
                          <div>
                            <div className="text-slate-500">Versi Perangkat Daerah</div>
                            <div className="font-semibold text-slate-900 mt-0.5">{r.sumberDanaOpd || '—'}</div>
                          </div>
                          <div>
                            <div className="text-slate-500">Versi Perbendaharaan</div>
                            <div className="font-semibold text-blue-800 mt-0.5">{r.sumberDanaPerbend || '—'}</div>
                          </div>
                          <div>
                            <div className="text-slate-500">Versi Kas Daerah</div>
                            <div className="font-semibold text-indigo-800 mt-0.5">{r.sumberDanaKasda || '—'}</div>
                          </div>
                          <div>
                            <div className="text-slate-500">Keputusan Final</div>
                            <div className={`font-bold mt-0.5 ${r.sumberDanaFinal ? 'text-emerald-700' : 'text-amber-700'}`}>
                              {r.sumberDanaFinal || (hasProposal ? 'Menunggu Persetujuan 3/3' : 'Belum Diusulkan')}
                            </div>
                          </div>
                        </div>

                        {/* Active Proposal & 3-Role Consensus Bar */}
                        {filterMode === 'PERLU_REKON' && hasProposal && (
                          <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-lg space-y-2.5">
                            <div className="flex flex-wrap items-start justify-between gap-2 text-xs">
                              <div className="space-y-0.5">
                                <div>
                                  <span className="text-amber-900 font-semibold">Usulan Final:</span>{' '}
                                  <strong className="text-slate-900">{r.usulanSumberDana}</strong>
                                </div>
                                <div className="text-slate-600">
                                  Diajukan oleh <strong>{r.usulanOlehName || r.usulanOlehRole}</strong>
                                  {r.usulanCatatan ? ` — "${r.usulanCatatan}"` : ''}
                                </div>
                              </div>
                              <span className="font-mono text-xs font-semibold text-amber-900 tabular-nums">
                                {approvals.length}/3 Setuju
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-4 text-xs">
                              {TRI_ROLES.map((tr) => {
                                const approved = approvals.includes(tr);
                                const isProposer = r.usulanOlehRole === tr;
                                return (
                                  <span key={tr} className="inline-flex items-center gap-1.5">
                                    {approved ? (
                                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                    ) : (
                                      <Clock className="w-3.5 h-3.5 text-slate-400" />
                                    )}
                                    <span className={approved ? 'font-semibold text-emerald-800' : 'text-slate-500'}>
                                      {TRI_ROLE_SHORT[tr]}
                                      {approved ? (isProposer ? ' (Pengaju)' : ' (Setuju)') : ' (Menunggu)'}
                                    </span>
                                  </span>
                                );
                              })}
                            </div>

                            {isTriRole && (
                              <div className="flex flex-wrap items-center gap-2 pt-1">
                                {!myApproved ? (
                                  <>
                                    <button
                                      type="button"
                                      disabled={busyKey === `app_${r.id}`}
                                      onClick={() => void handleApprove([r.id], `app_${r.id}`)}
                                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold rounded-lg cursor-pointer"
                                    >
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      {busyKey === `app_${r.id}` ? 'Menyimpan...' : 'Setujui Usulan'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setRejectOpenId(rejectOpenId === r.id ? null : r.id)}
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-medium rounded-lg cursor-pointer"
                                    >
                                      <XCircle className="w-3.5 h-3.5" />
                                      Tolak
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setCounterOpenId(counterOpenId === r.id ? null : r.id)}
                                      className="px-3 py-1.5 border border-slate-300 text-slate-700 hover:bg-white text-xs font-medium rounded-lg cursor-pointer"
                                    >
                                      Usul Alternatif
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <span className="text-xs text-slate-600">
                                      Menunggu persetujuan: <strong>{missingRoles.map((m) => TRI_ROLE_SHORT[m]).join(' & ')}</strong>
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => setCounterOpenId(counterOpenId === r.id ? null : r.id)}
                                      className="text-xs text-blue-700 hover:underline font-medium cursor-pointer"
                                    >
                                      Ubah Usulan
                                    </button>
                                  </>
                                )}
                              </div>
                            )}

                            {isTriRole && rejectOpenId === r.id && (
                              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-amber-200">
                                <input
                                  type="text"
                                  value={rejectNotes[r.id] || ''}
                                  onChange={(e) => setRejectNotes((p) => ({ ...p, [r.id]: e.target.value }))}
                                  placeholder="Alasan penolakan usulan (wajib)"
                                  className="flex-1 min-w-[220px] px-3 py-1.5 text-xs bg-white border border-rose-300 rounded-lg"
                                />
                                <button
                                  type="button"
                                  disabled={busyKey === `rej_${r.id}`}
                                  onClick={() => void handleReject([r.id], rejectNotes[r.id] || '', `rej_${r.id}`)}
                                  className="px-3 py-1.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-50 text-white text-xs font-semibold rounded-lg cursor-pointer"
                                >
                                  {busyKey === `rej_${r.id}` ? 'Menolak...' : 'Konfirmasi Tolak'}
                                </button>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Proposal Form */}
                        {showProposalForm && (
                          <div className="flex flex-wrap items-center gap-2.5 pt-1">
                            <select
                              value={selectedFinal[r.id] || ''}
                              onChange={(e) => setSelectedFinal((prev) => ({ ...prev, [r.id]: e.target.value }))}
                              className="min-w-[220px] flex-1 max-w-sm px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                            >
                              <option value="">-- Ajukan Sumber Dana Final (DPA) --</option>
                              {r.dpaSources.length > 0 && (
                                <optgroup label="Cocok dengan DPA Baris Ini">
                                  {r.dpaSources.map((s) => (
                                    <option key={`dm_${s}`} value={s}>
                                      {s}
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                              {extraSources.length > 0 && (
                                <optgroup label="Master DPA Lainnya">
                                  {extraSources.map((s) => (
                                    <option key={`de_${s}`} value={s}>
                                      {s}
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                            </select>

                            <input
                              type="text"
                              value={notes[r.id] || ''}
                              onChange={(e) => setNotes((prev) => ({ ...prev, [r.id]: e.target.value }))}
                              placeholder="Dasar / alasan usulan (wajib)"
                              className="min-w-[220px] flex-1 px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                            />

                            <button
                              type="button"
                              disabled={busyKey === `prop_${r.id}`}
                              onClick={() =>
                                void handlePropose(
                                  [r.id],
                                  selectedFinal[r.id] || '',
                                  notes[r.id] || '',
                                  `prop_${r.id}`,
                                )
                              }
                              className="px-4 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                            >
                              {busyKey === `prop_${r.id}` ? 'Mengajukan...' : hasProposal ? 'Kirim Usul Ulang' : 'Ajukan Usulan'}
                            </button>
                          </div>
                        )}

                        {filterMode === 'FINAL_REKON' && (
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Disepakati Tiga Pihak (Perangkat Daerah, Perbendaharaan, dan Kas Daerah)
                            </span>
                            {r.catatanRekon && (
                              <span>
                                <strong className="text-slate-800">Alasan:</strong> {r.catatanRekon}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}

          {totalPages > 1 && (
            <div className="px-4 py-3 bg-white border border-slate-200 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
              <span className="tabular-nums">
                Menampilkan kelompok {startIdx + 1}–{Math.min(startIdx + GROUPS_PER_PAGE, groups.length)} dari {groups.length} kelompok (Bulan dan Perangkat Daerah) · Halaman <strong>{safePage}</strong>/{totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1.5 border border-slate-300 bg-white rounded-md font-medium hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                >
                  Sebelumnya
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-3 py-1.5 border border-slate-300 bg-white rounded-md font-medium hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                >
                  Berikutnya
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
