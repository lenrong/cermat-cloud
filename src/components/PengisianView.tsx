import { useEffect, useMemo, useState } from 'react';
import { Lock, Unlock, Search, Check, AlertCircle, ChevronDown, ChevronRight } from 'lucide-react';
import {
  MONTHS,
  STATUS_LABELS,
  type InputLevel,
  type MasterSumberDana,
  type OpdItem,
  type RealisasiItem,
  type RekonStatus,
  type UserProfile,
} from '../types';
import { formatRupiah } from '../lib/reconcile';

interface PengisianViewProps {
  profile: UserProfile;
  realisasi: RealisasiItem[];
  opdList: OpdItem[];
  masterSources: MasterSumberDana[];
  onSubmitSource: (
    rows: RealisasiItem[],
    sumberDana: string,
    level: InputLevel,
    catatan: string,
  ) => Promise<{ updated: number; skippedLocked: number; autoFinalCount: number }>;
  onToggleLock: (rows: RealisasiItem[], lock: boolean, reason: string) => Promise<void>;
}

const STATUS_TEXT_CLASS: Record<RekonStatus, string> = {
  MENUNGGU: 'text-amber-700',
  FINAL_OTOMATIS: 'text-emerald-700',
  PERLU_REKON: 'text-red-700',
  FINAL_REKON: 'text-emerald-800',
};

export function PengisianView({
  profile,
  realisasi,
  opdList,
  masterSources,
  onSubmitSource,
  onToggleLock,
}: PengisianViewProps) {
  const [level, setLevel] = useState<InputLevel>('SP2D');
  const [bulanFilter, setBulanFilter] = useState<string>('ALL');
  const [opdFilter, setOpdFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [search, setSearch] = useState<string>('');
  const [selections, setSelections] = useState<Record<string, string>>({});
  const [catatanMap, setCatatanMap] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [page, setPage] = useState(1);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const PAGE_SIZE = 30;
  useEffect(() => {
    setPage(1);
  }, [level, bulanFilter, opdFilter, statusFilter, search]);

  function toggleExpand(key: string) {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function formatDateIndo(iso?: string): string {
    if (!iso) return '—';
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
    if (!m) return iso;
    const bulanNama = MONTHS[Number(m[2]) - 1];
    return bulanNama ? `${Number(m[3])} ${bulanNama} ${m[1]}` : iso;
  }

  const canFill = profile.role === 'opd' || profile.role === 'perbend' || profile.role === 'kasda';
  const canLock = profile.role === 'admin' || profile.role === 'perbend' || profile.role === 'kasda';
  const canUnlock = profile.role === 'admin';

  const allMasterNames = useMemo(
    () => Array.from(new Set(masterSources.map((m) => m.namaSumber))).sort((a, b) => a.localeCompare(b)),
    [masterSources],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return realisasi.filter((r) => {
      if (bulanFilter !== 'ALL' && r.bulan !== bulanFilter) return false;
      if (opdFilter !== 'ALL' && r.kodeOpd !== opdFilter) return false;
      if (statusFilter !== 'ALL' && r.statusRekon !== statusFilter) return false;
      if (q) {
        const hay = `${r.noSp2d} ${r.noSpm || ''} ${r.tanggalSp2d || ''} ${r.tanggalTransfer || ''} ${r.kodeOpd} ${r.namaOpd} ${r.kodeSubKeg} ${r.namaSubKeg} ${r.kodeAkun} ${r.namaAkun} ${r.uraian}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [realisasi, bulanFilter, opdFilter, statusFilter, search]);

  const grouped = useMemo(() => {
    if (level === 'REKENING') {
      return filtered.map((r) => ({
        key: r.id,
        title: r.noSp2d,
        subtitle: `${r.kodeSubKeg} ${r.namaSubKeg} · ${r.kodeAkun} ${r.namaAkun}`,
        meta: `${r.bulan} · ${r.namaOpd}`,
        rows: [r],
        totalNilai: r.nilaiRealisasi,
        allLocked: r.isLocked,
        allFinalRekon: r.statusRekon === 'FINAL_REKON',
        dpaMatched: r.dpaSources,
      }));
    }

    const map = new Map<string, RealisasiItem[]>();
    for (const r of filtered) {
      const k =
        level === 'SP2D'
          ? `${r.tahun}||${r.kodeOpd}||${r.noSp2d}`
          : `${r.tahun}||${r.kodeOpd}||${r.kodeSubKeg || r.namaSubKeg}`;
      const list = map.get(k) || [];
      list.push(r);
      map.set(k, list);
    }

    return Array.from(map.entries()).map(([key, rows]) => {
      const first = rows[0];
      const matchedSet = new Set<string>();
      rows.forEach((x) => x.dpaSources.forEach((s) => matchedSet.add(s)));
      return {
        key,
        title: level === 'SP2D' ? first.noSp2d : `${first.kodeSubKeg || '-'} · ${first.namaSubKeg}`,
        subtitle:
          level === 'SP2D'
            ? `${first.namaOpd} · ${rows.length} baris rekening`
            : `${first.namaOpd} · ${new Set(rows.map((x) => x.noSp2d)).size} SP2D · ${rows.length} baris`,
        meta: `${Array.from(new Set(rows.map((x) => x.bulan))).join(', ')}`,
        rows,
        totalNilai: rows.reduce((s, x) => s + x.nilaiRealisasi, 0),
        allLocked: rows.every((x) => x.isLocked),
        allFinalRekon: rows.every((x) => x.statusRekon === 'FINAL_REKON'),
        dpaMatched: Array.from(matchedSet),
      };
    });
  }, [filtered, level]);

  const roleCurrentVal = (r: RealisasiItem): string => {
    if (profile.role === 'opd') return r.sumberDanaOpd;
    if (profile.role === 'perbend') return r.sumberDanaPerbend;
    if (profile.role === 'kasda') return r.sumberDanaKasda;
    return r.sumberDanaFinal;
  };

  async function handleSaveGroup(groupKey: string, rows: RealisasiItem[]) {
    const val = selections[groupKey] || '';
    if (!val) {
      setFeedback({ type: 'err', text: 'Pilih sumber dana dari daftar resmi DPA terlebih dahulu.' });
      return;
    }
    setBusyKey(groupKey);
    setFeedback(null);
    try {
      const res = await onSubmitSource(rows, val, level, catatanMap[groupKey] || '');
      const parts = [`${res.updated} baris tersimpan`];
      if (res.autoFinalCount > 0) parts.push(`${res.autoFinalCount} otomatis Final`);
      if (res.skippedLocked > 0) parts.push(`${res.skippedLocked} dilewati (terkunci atau final rekonsiliasi)`);
      setFeedback({ type: 'ok', text: `${parts.join(' · ')}.` });
      setCatatanMap((prev) => ({ ...prev, [groupKey]: '' }));
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menyimpan pilihan sumber dana.' });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleLockAction(groupKey: string, rows: RealisasiItem[], lock: boolean) {
    setBusyKey(`lk_${groupKey}`);
    setFeedback(null);
    try {
      await onToggleLock(rows, lock, lock ? 'SP2D dikunci untuk menjaga keutuhan data rekonsiliasi' : 'Kunci dibuka oleh Administrator Sistem');
      setFeedback({
        type: 'ok',
        text: lock ? `SP2D ${rows[0].noSp2d} berhasil dikunci.` : `Kunci SP2D ${rows[0].noSp2d} berhasil dibuka.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal mengubah status kunci SP2D.' });
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Pengisian Sumber Dana · Berdasarkan daftar resmi Dokumen Pelaksanaan Anggaran (DPA)
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
            {canFill ? `Pengisian Sumber Dana (${profile.role === 'opd' ? 'Perangkat Daerah' : profile.role === 'perbend' ? 'Perbendaharaan' : 'Kas Daerah'})` : 'Pemantauan dan Penguncian SP2D'}
          </h1>
        </div>

        {/* Interactive level switcher */}
        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          {(
            [
              ['SP2D', 'Per SP2D'],
              ['SUB_KEGIATAN', 'Per Sub Kegiatan'],
              ['REKENING', 'Per Rekening'],
            ] as [InputLevel, string][]
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => setLevel(val)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                level === val ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Filters toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nomor SP2D, nomor SPM, keterangan dokumen, sub kegiatan, atau rekening..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
          />
        </div>

        <select
          value={bulanFilter}
          onChange={(e) => setBulanFilter(e.target.value)}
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
            value={opdFilter}
            onChange={(e) => setOpdFilter(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg max-w-[240px] focus:outline-none focus:border-blue-600"
          >
            <option value="ALL">Semua Perangkat Daerah</option>
            {opdList.map((o) => (
              <option key={o.id} value={o.kodeOpd}>
                {o.kodeOpd} - {o.namaOpd}
              </option>
            ))}
          </select>
        )}

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
        >
          <option value="ALL">Semua Status</option>
          <option value="MENUNGGU">{STATUS_LABELS.MENUNGGU}</option>
          <option value="PERLU_REKON">{STATUS_LABELS.PERLU_REKON}</option>
          <option value="FINAL_OTOMATIS">{STATUS_LABELS.FINAL_OTOMATIS}</option>
          <option value="FINAL_REKON">{STATUS_LABELS.FINAL_REKON}</option>
        </select>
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

      {!allMasterNames.length && (
        <div className="px-4 py-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
          Daftar Sumber Dana Induk DPA belum tersedia. Administrator Sistem perlu mengimpor berkas Rekapitulasi Sumber Dana / DPA terlebih dahulu agar pilihan tersedia.
        </div>
      )}

      {/* Main Data View */}
      {(() => {
        const totalPages = Math.max(1, Math.ceil(grouped.length / PAGE_SIZE));
        const safePage = Math.min(page, totalPages);
        const startIdx = (safePage - 1) * PAGE_SIZE;
        const pageGroups = grouped.slice(startIdx, startIdx + PAGE_SIZE);
        return (
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span className="tabular-nums">
            {grouped.length === 0
              ? '0 kelompok'
              : `Menampilkan ${startIdx + 1}–${Math.min(startIdx + PAGE_SIZE, grouped.length)} dari ${grouped.length.toLocaleString('id-ID')} kelompok (${filtered.length.toLocaleString('id-ID')} baris rekening)`}
          </span>
          <span>DPA sebagai pembanding · Keputusan final berdasarkan kesepakatan tiga pihak</span>
        </div>

        {grouped.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Tidak ada data yang cocok dengan filter saat ini.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {pageGroups.map((g) => {
              const first = g.rows[0];
              const isLocked = g.allLocked;
              const isReadOnly = !canFill || isLocked || g.allFinalRekon;
              const defaultVal =
                selections[g.key] ??
                (g.rows.every((r) => roleCurrentVal(r) === roleCurrentVal(first)) ? roleCurrentVal(first) : '');
              const extraSources = allMasterNames.filter((s) => !g.dpaMatched.includes(s));

              return (
                <div key={g.key} className="p-5 space-y-3 hover:bg-slate-50/60 transition-colors">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleExpand(g.key)}
                          className="inline-flex items-center gap-1.5 text-left group cursor-pointer"
                          title="Klik untuk melihat rincian Tanggal SP2D, Tanggal Transfer, SPM, dan Keterangan Dokumen"
                        >
                          {expandedKeys[g.key] ? (
                            <ChevronDown className="w-4 h-4 text-blue-700 shrink-0" />
                          ) : (
                            <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-blue-700 shrink-0" />
                          )}
                          <span className="font-mono text-sm font-semibold text-blue-800 group-hover:text-blue-950 group-hover:underline">
                            {g.title}
                          </span>
                        </button>
                        <span className="text-slate-300">·</span>
                        <span className="text-xs text-slate-500">{g.meta}</span>
                        {isLocked && (
                          <>
                            <span className="text-slate-300">·</span>
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-700">
                              <Lock className="w-3 h-3" />
                              Terkunci
                            </span>
                          </>
                        )}
                      </div>
                      <div className="text-xs text-slate-600 break-words pl-5">{g.subtitle}</div>
                    </div>

                    <div className="flex items-center gap-4 shrink-0">
                      <div className="text-right">
                        <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                          {formatRupiah(g.totalNilai)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          DPA: {first.dpaSumberDana || 'Belum tercantum di DPA'}
                        </div>
                      </div>

                      {level === 'SP2D' && canLock && (
                        <button
                          type="button"
                          disabled={busyKey === `lk_${g.key}`}
                          onClick={() => handleLockAction(g.key, g.rows, !isLocked)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                            isLocked
                              ? canUnlock
                                ? 'border-slate-300 text-slate-700 hover:bg-slate-100'
                                : 'border-slate-200 text-slate-400 cursor-not-allowed'
                              : 'border-slate-300 text-slate-700 hover:bg-slate-100'
                          }`}
                          title={isLocked && !canUnlock ? 'Hanya Administrator Sistem yang dapat membuka kunci' : undefined}
                        >
                          {isLocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                          {isLocked ? 'Buka Kunci' : 'Kunci SP2D'}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Expanded Document Detail Panel (on SP2D click) */}
                  {expandedKeys[g.key] && (
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3 text-xs">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div>
                          <div className="text-slate-500">Tanggal SP2D</div>
                          <div className="font-semibold text-slate-900 mt-0.5 tabular-nums">
                            {formatDateIndo(first.tanggalSp2d)}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500">Tanggal Transfer (Penentu Bulan)</div>
                          <div className="font-semibold text-blue-800 mt-0.5 tabular-nums">
                            {formatDateIndo(first.tanggalTransfer)}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500">Nomor SPM</div>
                          <div className="font-mono font-semibold text-slate-900 mt-0.5 break-all">
                            {first.noSpm || '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-500">Tanggal SPM</div>
                          <div className="font-semibold text-slate-900 mt-0.5 tabular-nums">
                            {formatDateIndo(first.tanggalSpm)}
                          </div>
                        </div>
                      </div>

                      <div className="pt-2.5 border-t border-slate-200">
                        <div className="text-slate-500">Keterangan Dokumen</div>
                        <div className="text-slate-800 mt-0.5 leading-relaxed">
                          {Array.from(new Set(g.rows.map((r) => r.uraian).filter(Boolean))).join(' · ') || '—'}
                        </div>
                      </div>

                      {level !== 'REKENING' && (
                        <div className="pt-2.5 border-t border-slate-200 overflow-x-auto">
                          <table className="w-full text-[11px]">
                            <thead className="text-slate-500 border-b border-slate-200">
                              <tr>
                                <th className="py-1.5 pr-3 text-left font-semibold">Rekening / Uraian</th>
                                {level === 'SUB_KEGIATAN' && (
                                  <th className="py-1.5 pr-3 text-left font-semibold">SP2D / SPM</th>
                                )}
                                <th className="py-1.5 pr-3 text-left font-semibold">Tanggal SP2D</th>
                                <th className="py-1.5 pr-3 text-left font-semibold">Tanggal Transfer</th>
                                <th className="py-1.5 text-right font-semibold">Nilai Realisasi</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200/70">
                              {g.rows.map((row) => (
                                <tr key={row.id}>
                                  <td className="py-1.5 pr-3 align-top">
                                    <div className="font-medium text-slate-900">
                                      {row.kodeAkun} {row.namaAkun}
                                    </div>
                                    {row.uraian && (
                                      <div className="text-slate-500 mt-0.5">{row.uraian}</div>
                                    )}
                                  </td>
                                  {level === 'SUB_KEGIATAN' && (
                                    <td className="py-1.5 pr-3 align-top font-mono text-slate-700">
                                      <div>{row.noSp2d}</div>
                                      {row.noSpm && (
                                        <div className="text-[10px] text-slate-500">Nomor SPM: {row.noSpm}</div>
                                      )}
                                    </td>
                                  )}
                                  <td className="py-1.5 pr-3 align-top whitespace-nowrap text-slate-700 tabular-nums">
                                    {formatDateIndo(row.tanggalSp2d)}
                                  </td>
                                  <td className="py-1.5 pr-3 align-top whitespace-nowrap text-blue-800 font-medium tabular-nums">
                                    {formatDateIndo(row.tanggalTransfer)}
                                  </td>
                                  <td className="py-1.5 align-top text-right font-mono font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                                    {formatRupiah(row.nilaiRealisasi)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}

                  {/* 4 Version Comparison Row */}
                  {level === 'REKENING' ? (
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs pt-2 border-t border-slate-100">
                      <div>
                        <div className="text-slate-400">Versi Perangkat Daerah</div>
                        <div className="font-medium text-slate-800 mt-0.5">{first.sumberDanaOpd || '—'}</div>
                      </div>
                      <div>
                        <div className="text-slate-400">Versi Perbendaharaan</div>
                        <div className="font-medium text-slate-800 mt-0.5">{first.sumberDanaPerbend || '—'}</div>
                      </div>
                      <div>
                        <div className="text-slate-400">Versi Kas Daerah</div>
                        <div className="font-medium text-slate-800 mt-0.5">{first.sumberDanaKasda || '—'}</div>
                      </div>
                      <div>
                        <div className="text-slate-400">Keputusan Final</div>
                        <div className="font-semibold text-emerald-700 mt-0.5">{first.sumberDanaFinal || '—'}</div>
                      </div>
                      <div>
                        <div className="text-slate-400">Status</div>
                        <div className={`font-semibold mt-0.5 ${STATUS_TEXT_CLASS[first.statusRekon]}`}>
                          {STATUS_LABELS[first.statusRekon]}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-slate-600 pt-2 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-1">
                      <span>Perangkat Daerah terisi: <strong className="tabular-nums">{g.rows.filter((r) => r.sumberDanaOpd).length}/{g.rows.length}</strong></span>
                      <span>Perbendaharaan terisi: <strong className="tabular-nums">{g.rows.filter((r) => r.sumberDanaPerbend).length}/{g.rows.length}</strong></span>
                      <span>Kas Daerah terisi: <strong className="tabular-nums">{g.rows.filter((r) => r.sumberDanaKasda).length}/{g.rows.length}</strong></span>
                      <span>Perlu Rekonsiliasi: <strong className="text-red-700 tabular-nums">{g.rows.filter((r) => r.statusRekon === 'PERLU_REKON').length}</strong></span>
                      <span>Final: <strong className="text-emerald-700 tabular-nums">{g.rows.filter((r) => r.statusRekon === 'FINAL_OTOMATIS' || r.statusRekon === 'FINAL_REKON').length}</strong></span>
                    </div>
                  )}

                  {/* DPA Dropdown Selection Controls */}
                  {canFill && (
                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      <select
                        value={defaultVal}
                        disabled={isReadOnly}
                        onChange={(e) => setSelections((prev) => ({ ...prev, [g.key]: e.target.value }))}
                        className="min-w-[240px] flex-1 max-w-sm px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg disabled:bg-slate-100 disabled:text-slate-400 focus:outline-none focus:border-blue-600"
                      >
                        <option value="">-- Pilih Sumber Dana dari DPA --</option>
                        {g.dpaMatched.length > 0 && (
                          <optgroup label="Sesuai dengan DPA Baris Ini">
                            {g.dpaMatched.map((s) => (
                              <option key={`m_${s}`} value={s}>
                                {s}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {extraSources.length > 0 && (
                          <optgroup label="Sumber Dana Lain di Daftar Induk DPA">
                            {extraSources.map((s) => (
                              <option key={`e_${s}`} value={s}>
                                {s}
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>

                      <input
                        type="text"
                        disabled={isReadOnly}
                        value={catatanMap[g.key] || ''}
                        onChange={(e) => setCatatanMap((prev) => ({ ...prev, [g.key]: e.target.value }))}
                        placeholder="Catatan opsional (tersimpan di riwayat)"
                        className="min-w-[200px] flex-1 max-w-xs px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg disabled:bg-slate-100 focus:outline-none focus:border-blue-600"
                      />

                      <button
                        type="button"
                        disabled={isReadOnly || busyKey === g.key || !defaultVal}
                        onClick={() => handleSaveGroup(g.key, g.rows)}
                        className="px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        {busyKey === g.key
                          ? 'Menyimpan...'
                          : level === 'REKENING'
                            ? 'Simpan'
                            : `Terapkan (${g.rows.length} baris)`}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {totalPages > 1 && (
          <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
            <span className="tabular-nums">
              Halaman <strong>{safePage}</strong> dari <strong>{totalPages}</strong>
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
        );
      })()}
    </div>
  );
}
