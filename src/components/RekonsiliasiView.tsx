import { useMemo, useState } from 'react';
import { Scale, Check, AlertCircle } from 'lucide-react';
import type { MasterSumberDana, RealisasiItem, UserProfile } from '../types';
import { formatRupiah } from '../lib/reconcile';

interface RekonsiliasiViewProps {
  profile: UserProfile;
  realisasi: RealisasiItem[];
  masterSources: MasterSumberDana[];
  onDecide: (row: RealisasiItem, finalSumberDana: string, catatanRekon: string) => Promise<void>;
}

export function RekonsiliasiView({
  profile,
  realisasi,
  masterSources,
  onDecide,
}: RekonsiliasiViewProps) {
  const [filterMode, setFilterMode] = useState<'PERLU_REKON' | 'FINAL_REKON'>('PERLU_REKON');
  const [selectedFinal, setSelectedFinal] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const canDecide = profile.role === 'admin' || profile.role === 'perbend' || profile.role === 'kasda';

  const allMasterNames = useMemo(
    () => Array.from(new Set(masterSources.map((m) => m.namaSumber))).sort((a, b) => a.localeCompare(b)),
    [masterSources],
  );

  const rows = useMemo(
    () => realisasi.filter((r) => r.statusRekon === filterMode),
    [realisasi, filterMode],
  );

  const perluCount = realisasi.filter((r) => r.statusRekon === 'PERLU_REKON').length;
  const resolvedCount = realisasi.filter((r) => r.statusRekon === 'FINAL_REKON').length;

  async function handleDecide(row: RealisasiItem) {
    const finalVal = selectedFinal[row.id] || '';
    const alasan = (notes[row.id] || '').trim();
    if (!finalVal) {
      setFeedback({ type: 'err', text: 'Pilih Keputusan Sumber Dana Final dari daftar DPA.' });
      return;
    }
    if (!alasan) {
      setFeedback({ type: 'err', text: 'Isi alasan/dasar kesepakatan rekonsiliasi untuk riwayat audit.' });
      return;
    }
    setBusyId(row.id);
    setFeedback(null);
    try {
      await onDecide(row, finalVal, alasan);
      setFeedback({
        type: 'ok',
        text: `Rekonsiliasi SP2D ${row.noSp2d} diputuskan Final: ${finalVal}. Isian asli OPD, Perbend, dan Kasda tetap utuh.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menyimpan keputusan rekon.' });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Tidak ada role yang otomatis menang · Isian OPD, Perbend, dan Kasda tetap tersimpan utuh
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">
            Rekonsiliasi Selisih Sumber Dana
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
            Perlu Rekon ({perluCount})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('FINAL_REKON')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              filterMode === 'FINAL_REKON' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Selesai Rekon ({resolvedCount})
          </button>
        </div>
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

      {rows.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <Scale className="w-7 h-7 text-slate-400 mx-auto" />
          <p className="text-sm font-medium text-slate-900">
            {filterMode === 'PERLU_REKON' ? 'Tidak ada selisih yang perlu direkon' : 'Belum ada keputusan rekonsiliasi'}
          </p>
          <p className="text-xs text-slate-500">
            {filterMode === 'PERLU_REKON'
              ? 'Selisih akan muncul otomatis bila OPD, Perbendaharaan, dan Kasda memilih sumber dana berbeda.'
              : 'Baris yang sudah diputuskan lewat rapat rekonsiliasi akan tercatat di sini beserta riwayat lengkapnya.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {rows.map((r) => {
            const extraSources = allMasterNames.filter((s) => !r.dpaSources.includes(s));
            return (
              <div key={r.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-slate-900">{r.noSp2d}</span>
                      <span className="text-slate-300">·</span>
                      <span className="text-xs text-slate-500">{r.bulan} {r.tahun}</span>
                      <span className="text-slate-300">·</span>
                      <span className="text-xs text-slate-600 font-medium">{r.namaOpd}</span>
                    </div>
                    <div className="text-xs text-slate-600">
                      {r.kodeSubKeg} {r.namaSubKeg} — {r.kodeAkun} {r.namaAkun}
                    </div>
                    {r.uraian && <div className="text-xs text-slate-500">{r.uraian}</div>}
                  </div>
                  <div className="text-right font-mono text-sm font-semibold text-slate-900 tabular-nums">
                    {formatRupiah(r.nilaiRealisasi)}
                  </div>
                </div>

                {/* Comparison Grid */}
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-xs">
                  <div>
                    <div className="text-slate-500">DPA Pembanding</div>
                    <div className="font-medium text-slate-700 mt-1">{r.dpaSumberDana || 'Tidak ada di DPA'}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Versi SKPD / OPD</div>
                    <div className="font-semibold text-slate-900 mt-1">{r.sumberDanaOpd || '—'}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Versi Perbend</div>
                    <div className="font-semibold text-blue-800 mt-1">{r.sumberDanaPerbend || '—'}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Versi Kasda</div>
                    <div className="font-semibold text-indigo-800 mt-1">{r.sumberDanaKasda || '—'}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Keputusan Final</div>
                    <div className={`font-bold mt-1 ${r.sumberDanaFinal ? 'text-emerald-700' : 'text-red-700'}`}>
                      {r.sumberDanaFinal || 'Belum Diputuskan'}
                    </div>
                  </div>
                </div>

                {filterMode === 'PERLU_REKON' && canDecide && (
                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <select
                      value={selectedFinal[r.id] || ''}
                      onChange={(e) => setSelectedFinal((prev) => ({ ...prev, [r.id]: e.target.value }))}
                      className="min-w-[230px] flex-1 max-w-sm px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    >
                      <option value="">-- Pilih Sumber Dana Final (DPA) --</option>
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
                      placeholder="Dasar / alasan kesepakatan rekonsiliasi (wajib)"
                      className="min-w-[240px] flex-1 px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />

                    <button
                      type="button"
                      disabled={busyId === r.id}
                      onClick={() => handleDecide(r)}
                      className="px-4 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      {busyId === r.id ? 'Menyimpan...' : 'Tetapkan Final Rekon'}
                    </button>
                  </div>
                )}

                {filterMode === 'FINAL_REKON' && r.catatanRekon && (
                  <div className="text-xs text-slate-600 pt-1">
                    <span className="font-semibold text-slate-800">Alasan Rekon:</span> {r.catatanRekon}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
