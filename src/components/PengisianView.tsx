import { useMemo, useState } from 'react';
import { Lock, Unlock, Search, Check, AlertCircle } from 'lucide-react';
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
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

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
        const hay = `${r.noSp2d} ${r.kodeOpd} ${r.namaOpd} ${r.kodeSubKeg} ${r.namaSubKeg} ${r.kodeAkun} ${r.namaAkun} ${r.uraian}`.toLowerCase();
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
          ? `${r.kodeOpd}||${r.noSp2d}`
          : `${r.kodeOpd}||${r.kodeSubKeg || r.namaSubKeg}`;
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
      setFeedback({ type: 'err', text: 'Pilih sumber dana dari dropdown DPA terlebih dahulu (tidak dapat diketik).' });
      return;
    }
    setBusyKey(groupKey);
    setFeedback(null);
    try {
      const res = await onSubmitSource(rows, val, level, catatanMap[groupKey] || '');
      const parts = [`${res.updated} baris tersimpan`];
      if (res.autoFinalCount > 0) parts.push(`${res.autoFinalCount} otomatis Final`);
      if (res.skippedLocked > 0) parts.push(`${res.skippedLocked} dilewati (terkunci/final rekon)`);
      setFeedback({ type: 'ok', text: `${parts.join(' · ')}.` });
      setCatatanMap((prev) => ({ ...prev, [groupKey]: '' }));
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menyimpan pilihan.' });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleLockAction(groupKey: string, rows: RealisasiItem[], lock: boolean) {
    setBusyKey(`lk_${groupKey}`);
    setFeedback(null);
    try {
      await onToggleLock(rows, lock, lock ? 'SP2D dikunci untuk menjaga data rekonsiliasi' : 'Kunci dibuka oleh Admin');
      setFeedback({
        type: 'ok',
        text: lock ? `SP2D ${rows[0].noSp2d} berhasil dikunci.` : `Kunci SP2D ${rows[0].noSp2d} dibuka.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal mengubah kunci SP2D.' });
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Pengisian Sumber Dana · Sumber pilihan resmi dari DPA (tanpa ketik bebas)
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
            {canFill ? `Input Sumber Dana (${profile.role === 'opd' ? 'SKPD/OPD' : profile.role === 'perbend' ? 'Perbendaharaan' : 'Kasda'})` : 'Kontrol & Kuncian SP2D'}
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
            placeholder="Cari nomor SP2D, sub kegiatan, atau rekening..."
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
            <option value="ALL">Semua OPD</option>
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
          <option value="MENUNGGU">Menunggu</option>
          <option value="PERLU_REKON">Perlu Rekon</option>
          <option value="FINAL_OTOMATIS">Final Otomatis</option>
          <option value="FINAL_REKON">Final Rekon</option>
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
          Master Sumber Dana DPA belum tersedia. Admin perlu mengimpor file Rekap Sumber Dana / DPA terlebih dahulu agar pilihan dropdown muncul.
        </div>
      )}

      {/* Main Data View */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between text-xs text-slate-500">
          <span className="tabular-nums">
            Menampilkan {grouped.length} grup ({filtered.length} baris rekening)
          </span>
          <span>DPA hanya pembanding · Tidak otomatis menang</span>
        </div>

        {grouped.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Tidak ada data yang cocok dengan filter saat ini.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {grouped.map((g) => {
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
                        <span className="font-mono text-sm font-semibold text-slate-900">{g.title}</span>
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
                      <div className="text-xs text-slate-600 break-words">{g.subtitle}</div>
                    </div>

                    <div className="flex items-center gap-4 shrink-0">
                      <div className="text-right">
                        <div className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                          {formatRupiah(g.totalNilai)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          DPA: {first.dpaSumberDana || 'Belum ada di DPA'}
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
                          title={isLocked && !canUnlock ? 'Hanya Admin yang dapat membuka kunci' : undefined}
                        >
                          {isLocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                          {isLocked ? 'Buka' : 'Kunci'}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 4 Version Comparison Row */}
                  {level === 'REKENING' ? (
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs pt-2 border-t border-slate-100">
                      <div>
                        <div className="text-slate-400">Versi OPD</div>
                        <div className="font-medium text-slate-800 mt-0.5">{first.sumberDanaOpd || '—'}</div>
                      </div>
                      <div>
                        <div className="text-slate-400">Versi Perbend</div>
                        <div className="font-medium text-slate-800 mt-0.5">{first.sumberDanaPerbend || '—'}</div>
                      </div>
                      <div>
                        <div className="text-slate-400">Versi Kasda</div>
                        <div className="font-medium text-slate-800 mt-0.5">{first.sumberDanaKasda || '—'}</div>
                      </div>
                      <div>
                        <div className="text-slate-400">Versi Final</div>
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
                      <span>OPD terisi: <strong className="tabular-nums">{g.rows.filter((r) => r.sumberDanaOpd).length}/{g.rows.length}</strong></span>
                      <span>Perbend terisi: <strong className="tabular-nums">{g.rows.filter((r) => r.sumberDanaPerbend).length}/{g.rows.length}</strong></span>
                      <span>Kasda terisi: <strong className="tabular-nums">{g.rows.filter((r) => r.sumberDanaKasda).length}/{g.rows.length}</strong></span>
                      <span>Perlu Rekon: <strong className="text-red-700 tabular-nums">{g.rows.filter((r) => r.statusRekon === 'PERLU_REKON').length}</strong></span>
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
                          <optgroup label="Cocok dengan DPA Baris Ini">
                            {g.dpaMatched.map((s) => (
                              <option key={`m_${s}`} value={s}>
                                {s}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {extraSources.length > 0 && (
                          <optgroup label="Sumber Dana Lain di Master DPA">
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
      </div>
    </div>
  );
}
