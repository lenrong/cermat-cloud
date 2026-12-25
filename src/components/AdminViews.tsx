import { useEffect, useMemo, useState } from 'react';
import { Upload, Check, AlertCircle, Database, FileSpreadsheet, Save, Trash2, KeyRound, Copy, UserPlus } from 'lucide-react';
import {
  ROLE_LABELS,
  type DpaItem,
  type LocalAccountSummary,
  type OpdItem,
  type RealisasiItem,
  type UserProfile,
  type UserRole,
} from '../types';
import { parseDpaExcel, parseRealisasiExcel } from '../lib/excelEngine';
import {
  clearAllImportedData,
  deleteLocalAccount,
  deleteRealisasiByIds,
  deleteSampleDataset,
  generateAllLocalAccounts,
  importDpaToDb,
  importRealisasiToDb,
  listLocalAccounts,
  updateLocalAccount,
  updateUserRole,
  upsertLocalAccount,
  type DpaImportMode,
} from '../lib/apiService';
import { RegisterSp2dCard } from './RegisterSp2dCard';

/* ================= IMPOR DATA (ADMIN ONLY) ================= */
interface ImporDataViewProps {
  profile: UserProfile;
  dpaItems: DpaItem[];
  realisasi: RealisasiItem[];
  defaultTahun?: number;
  onDataImported: () => Promise<void>;
  onSeedSample: () => Promise<void>;
  seeding: boolean;
}

export function ImporDataView({
  profile,
  dpaItems,
  realisasi,
  defaultTahun,
  onDataImported,
  onSeedSample,
  seeding,
}: ImporDataViewProps) {
  const [tahun, setTahun] = useState<number>(defaultTahun || new Date().getFullYear());
  useEffect(() => {
    if (defaultTahun) setTahun(defaultTahun);
  }, [defaultTahun]);
  const [dpaMode, setDpaMode] = useState<DpaImportMode>('PARTIAL');
  const [syncOpenRealisasi, setSyncOpenRealisasi] = useState<boolean>(true);
  const [dpaStatus, setDpaStatus] = useState<{ type: 'ok' | 'err' | 'info'; text: string } | null>(null);
  const [rlStatus, setRlStatus] = useState<{ type: 'ok' | 'err' | 'info'; text: string } | null>(null);
  const [cleanupStatus, setCleanupStatus] = useState<{ type: 'ok' | 'err' | 'info'; text: string } | null>(null);
  const [busyDpa, setBusyDpa] = useState(false);
  const [busyRl, setBusyRl] = useState(false);
  const [busyDeleteKey, setBusyDeleteKey] = useState<string | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [skipExisting, setSkipExisting] = useState(true);

  const existingDpaForYear = useMemo(() => {
    const rows = dpaItems.filter((d) => d.tahun === tahun);
    return {
      count: rows.length,
      pagu: rows.reduce((s, d) => s + (Number(d.pagu) || 0), 0),
    };
  }, [dpaItems, tahun]);

  const sampleRlCount = useMemo(
    () => realisasi.filter((r) => r.id.startsWith('rl_sample_')).length,
    [realisasi],
  );
  const sampleDpaCount = useMemo(
    () => dpaItems.filter((d) => d.id.startsWith('dpa_smp_')).length,
    [dpaItems],
  );

  const monthGroups = useMemo(() => {
    const map = new Map<
      string,
      { label: string; tahun: number; bulanIndex: number; ids: string[]; sampleCount: number; inBaCount: number }
    >();
    for (const r of realisasi) {
      const key = `${r.tahun}-${String(r.bulanIndex).padStart(2, '0')}`;
      const cur = map.get(key) || {
        label: `${r.bulan} ${r.tahun}`,
        tahun: r.tahun,
        bulanIndex: r.bulanIndex,
        ids: [],
        sampleCount: 0,
        inBaCount: 0,
      };
      cur.ids.push(r.id);
      if (r.id.startsWith('rl_sample_')) cur.sampleCount++;
      if (r.baRekonId) cur.inBaCount++;
      map.set(key, cur);
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([key, val]) => ({ key, ...val }));
  }, [realisasi]);

  async function handleDpaUpload(file: File | undefined) {
    if (!file) return;
    if (!/\.xlsx$/i.test(file.name)) {
      setDpaStatus({ type: 'err', text: 'Berkas harus berformat .xlsx.' });
      return;
    }
    if (!Number.isFinite(tahun) || tahun < 2000 || tahun > 2100) {
      setDpaStatus({ type: 'err', text: 'Tahun anggaran harus antara 2000 dan 2100.' });
      return;
    }
    setBusyDpa(true);
    setDpaStatus({ type: 'info', text: 'Membaca dan menyimpan data DPA ke basis data...' });
    try {
      const parsed = await parseDpaExcel(file, tahun);
      const res = await importDpaToDb(
        parsed.rows,
        parsed.opds,
        parsed.sources,
        { mode: dpaMode, tahun, syncOpenRealisasi },
        (text) => setDpaStatus({ type: 'info', text }),
      );
      await onDataImported();
      const fmtRp = (n: number) => `Rp ${Math.round(n).toLocaleString('id-ID')}`;
      const delta = res.paguAfter - res.paguBefore;
      const deltaText =
        delta === 0
          ? 'Total Pagu tetap'
          : `Selisih Pagu ${delta > 0 ? '+' : '-'}${fmtRp(Math.abs(delta))}`;
      const deletedPart =
        res.dpaDeleted > 0 ? `, ${res.dpaDeleted.toLocaleString('id-ID')} baris lama dihapus/digeser` : '';
      const syncPart =
        res.refreshedRealisasiCount > 0
          ? ` · ${res.refreshedRealisasiCount.toLocaleString('id-ID')} transaksi belum final disegarkan pembanding DPA-nya (Final/Terkunci/BA tetap utuh)`
          : '';
      setDpaStatus({
        type: 'ok',
        text: `Selesai mengimpor DPA TA ${tahun}: ${res.dpaNew.toLocaleString('id-ID')} baris baru, ${res.dpaUpdated.toLocaleString('id-ID')} baris diperbarui${deletedPart}. ${deltaText} (Total lingkup: ${fmtRp(res.paguAfter)})${syncPart}.`,
      });
    } catch (err) {
      setDpaStatus({ type: 'err', text: err instanceof Error ? err.message : 'Gagal mengimpor Data DPA.' });
    } finally {
      setBusyDpa(false);
    }
  }

  async function handleRealisasiUpload(file: File | undefined) {
    if (!file) return;
    if (!/\.xlsx$/i.test(file.name)) {
      setRlStatus({ type: 'err', text: 'Berkas harus berformat .xlsx.' });
      return;
    }
    setBusyRl(true);
    setRlStatus({ type: 'info', text: 'Membaca laporan realisasi & mendeteksi bulan dari kolom tanggal...' });
    try {
      const parsed = await parseRealisasiExcel(file, tahun);
      const res = await importRealisasiToDb(
        parsed.rows,
        parsed.opds,
        skipExisting,
        (text) => setRlStatus({ type: 'info', text }),
      );
      await onDataImported();
      const notes: string[] = [
        `Periode terdeteksi: ${parsed.monthSummary.join(', ')}.`,
        `Kolom tanggal: "${parsed.detectedDateColName}" (${parsed.detectedDateOrder === 'MDY' ? 'MM/DD/YYYY' : 'DD/MM/YYYY'}).`,
      ];
      if (parsed.sampleDates.length) {
        notes.push(`Contoh terbaca: ${parsed.sampleDates.join(', ')}.`);
      }
      if (!parsed.hasNoSp2dCol) {
        notes.push('Kolom Nomor SP2D tidak ditemukan sehingga dibuatkan kode SP2D otomatis berbasis isi baris.');
      }
      if (parsed.emptyDateRows > 0) {
        notes.push(`${parsed.emptyDateRows} baris tanpa tanggal mengikuti tanggal terdekat yang valid.`);
      }
      setRlStatus({
        type: 'ok',
        text: `Selesai: ${res.inserted.toLocaleString('id-ID')} baru, ${res.updated.toLocaleString('id-ID')} diperbarui, ${res.skipped.toLocaleString('id-ID')} dilewati (anti-duplikat). ${notes.join(' ')}`,
      });
    } catch (err) {
      setRlStatus({ type: 'err', text: err instanceof Error ? err.message : 'Gagal impor realisasi.' });
    } finally {
      setBusyRl(false);
    }
  }

  async function handleDeleteSample() {
    setBusyDeleteKey('SAMPLE');
    setCleanupStatus(null);
    try {
      await deleteSampleDataset();
      await onDataImported();
      setConfirmDeleteKey(null);
      setCleanupStatus({ type: 'ok', text: 'Data contoh APBD berhasil dihapus dari database.' });
    } catch (err) {
      setCleanupStatus({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menghapus data contoh.' });
    } finally {
      setBusyDeleteKey(null);
    }
  }

  async function handleDeleteMonth(key: string, label: string, ids: string[]) {
    setBusyDeleteKey(key);
    setCleanupStatus(null);
    try {
      const deleted = await deleteRealisasiByIds(ids, label);
      await onDataImported();
      setConfirmDeleteKey(null);
      setCleanupStatus({ type: 'ok', text: `${deleted.toLocaleString('id-ID')} baris realisasi periode ${label} berhasil dihapus.` });
    } catch (err) {
      setCleanupStatus({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menghapus data bulan tersebut.' });
    } finally {
      setBusyDeleteKey(null);
    }
  }

  async function handleClearAllImported() {
    setBusyDeleteKey('ALL');
    setCleanupStatus({ type: 'info', text: 'Memulai penghapusan seluruh data impor...' });
    try {
      const c = await clearAllImportedData();
      await onDataImported();
      setConfirmDeleteKey(null);
      setCleanupStatus({
        type: 'ok',
        text: `Selesai mengosongkan basis data impor: ${c.realisasi.toLocaleString('id-ID')} Realisasi, ${c.dpaItems.toLocaleString('id-ID')} Data DPA, ${c.opdList.toLocaleString('id-ID')} Perangkat Daerah, ${c.masterSumberDana.toLocaleString('id-ID')} Master Sumber Dana, ${c.sp2dLocks.toLocaleString('id-ID')} Kunci SP2D, dan ${c.baRekon.toLocaleString('id-ID')} Berita Acara Rekonsiliasi dihapus. Akun pengguna dan Riwayat Jejak Audit tetap aman.`,
      });
    } catch (err) {
      setCleanupStatus({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengosongkan data impor.',
      });
    } finally {
      setBusyDeleteKey(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">Khusus Administrator Sistem · Data DPA menjadi sumber daftar pilihan resmi &amp; pembanding</p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">Impor Data Anggaran dan Realisasi (Excel)</h1>
        </div>
        <button
          type="button"
          onClick={onSeedSample}
          disabled={seeding}
          className="inline-flex items-center gap-2 px-4 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-50"
        >
          <Database className="w-3.5 h-3.5" />
          {seeding ? 'Memuat Contoh...' : 'Muat Data Contoh APBD'}
        </button>
      </div>

      {/* Step 1: DPA */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">1. Impor Rekapitulasi Sumber Dana / DPA (Pembanding)</h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Mengisi daftar Perangkat Daerah, referensi DPA per sub kegiatan dan rekening, serta daftar pilihan sumber dana resmi. Aman untuk pergeseran anggaran karena realisasi yang sudah Final, Terkunci, atau masuk Berita Acara tetap utuh.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-slate-600">Tahun:</label>
            <input
              type="number"
              value={tahun}
              onChange={(e) => setTahun(Number(e.target.value) || new Date().getFullYear())}
              className="w-24 px-2.5 py-1.5 text-sm border border-slate-300 rounded-lg font-mono tabular-nums"
            />
          </div>
        </div>

        {existingDpaForYear.count > 0 && (
          <div className="px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
            <span>
              Saat ini tersimpan untuk <strong>Tahun Anggaran {tahun}</strong>:{' '}
              <strong className="tabular-nums">{existingDpaForYear.count.toLocaleString('id-ID')} rincian DPA</strong>{' '}
              (Total Pagu:{' '}
              <strong className="font-mono tabular-nums">
                Rp {Math.round(existingDpaForYear.pagu).toLocaleString('id-ID')}
              </strong>
              ).
            </span>
            <span className="text-slate-500">Pilih mode pergeseran di bawah jika mengunggah DPA Perubahan/Pergeseran.</span>
          </div>
        )}

        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-700">Sifat Impor / Perubahan DPA:</div>
          <div className="grid md:grid-cols-3 gap-2.5">
            {(
              [
                {
                  id: 'PARTIAL',
                  title: 'Tambah / Perbarui Sebagian (Parsial)',
                  desc: 'Hanya menambah rincian baru dan memperbarui pagu baris yang sama. Rincian DPA lain tetap dipertahankan.',
                },
                {
                  id: 'SYNC_OPD',
                  title: 'Pergeseran per SKPD dalam Berkas',
                  desc: 'Menyelaraskan penuh rincian DPA khusus bagi Perangkat Daerah dalam berkas; baris lama yang digeser di SKPD tersebut dihapus agar pagu tidak ganda.',
                },
                {
                  id: 'SYNC_YEAR',
                  title: 'Pergeseran / Perubahan Penuh 1 Tahun',
                  desc: 'Menyelaraskan 100% seluruh rincian DPA pada tahun terpilih sesuai berkas terbaru; baris lama yang hilang/bergeser dihapus.',
                },
              ] as const
            ).map((opt) => {
              const active = dpaMode === opt.id;
              return (
                <label
                  key={opt.id}
                  className={`flex items-start gap-2.5 p-3 rounded-lg border text-xs cursor-pointer transition-colors ${
                    active ? 'bg-blue-50/70 border-blue-600 text-slate-900' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="dpaMode"
                    checked={active}
                    onChange={() => setDpaMode(opt.id)}
                    className="mt-0.5 accent-blue-700"
                  />
                  <div>
                    <div className="font-semibold text-slate-900">{opt.title}</div>
                    <div className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">{opt.desc}</div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={syncOpenRealisasi}
            onChange={(e) => setSyncOpenRealisasi(e.target.checked)}
            className="mt-0.5 rounded border-slate-300"
          />
          <span>
            <b>Segarkan pembanding DPA pada transaksi realisasi yang belum final</b> (transaksi yang sudah <b>Final</b>, <b>Terkunci</b>, atau masuk <b>Berita Acara Rekonsiliasi</b> tidak akan disentuh).
          </span>
        </label>

        <label className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium rounded-lg cursor-pointer transition-colors">
          <Upload className="w-4 h-4" />
          <span>{busyDpa ? 'Memproses DPA...' : 'Pilih Berkas Rekapitulasi Sumber Dana (.xlsx)'}</span>
          <input
            type="file"
            accept=".xlsx"
            hidden
            disabled={busyDpa}
            onChange={(e) => {
              void handleDpaUpload(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>

        {dpaStatus && (
          <div
            className={`flex items-start gap-2 text-xs px-3 py-2.5 rounded-lg border leading-relaxed ${
              dpaStatus.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : dpaStatus.type === 'err'
                  ? 'bg-red-50 border-red-200 text-red-700'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            {dpaStatus.type === 'ok' ? <Check className="w-4 h-4 shrink-0 mt-0.5" /> : dpaStatus.type === 'err' ? <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" /> : null}
            <span>{dpaStatus.text}</span>
          </div>
        )}
      </div>

      {/* Step 2: Realisasi */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">2. Impor Laporan Realisasi SP2D</h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Bulan transaksi otomatis ditentukan dari kolom <b>Tanggal Transfer</b> (cadangan: <b>Tanggal SP2D</b>). Data <b>Tanggal SP2D</b>, <b>Tanggal Transfer</b>, <b>Nomor SPM</b>, <b>Tanggal SPM</b>, dan <b>Keterangan Dokumen</b> ikut disimpan dan tampil saat SP2D diklik. Kunci anti-duplikat memakai kombinasi <b>Nomor SP2D / Tanggal + Perangkat Daerah + Sub Kegiatan + Rekening + Nilai</b>.
          </p>
        </div>

        <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={skipExisting}
            onChange={(e) => setSkipExisting(e.target.checked)}
            className="mt-0.5 rounded border-slate-300"
          />
          <span>
            <b>Lewati baris yang sudah ada</b> (disarankan dan lebih cepat — hanya menambah baris baru; jika dimatikan, baris yang sama akan diperbarui tanpa menghapus pengisian Perangkat Daerah, Perbendaharaan, Kas Daerah, dan Keputusan Final).
          </span>
        </label>

        <label className="inline-flex items-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-lg cursor-pointer transition-colors">
          <FileSpreadsheet className="w-4 h-4" />
          <span>{busyRl ? 'Memproses Realisasi...' : 'Pilih Berkas Laporan Realisasi (.xlsx)'}</span>
          <input
            type="file"
            accept=".xlsx"
            hidden
            disabled={busyRl}
            onChange={(e) => {
              void handleRealisasiUpload(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>

        {rlStatus && (
          <div
            className={`flex items-start gap-2 text-xs px-3 py-2.5 rounded-lg border leading-relaxed ${
              rlStatus.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : rlStatus.type === 'err'
                  ? 'bg-red-50 border-red-200 text-red-700'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            {rlStatus.type === 'ok' ? <Check className="w-4 h-4 shrink-0 mt-0.5" /> : rlStatus.type === 'err' ? <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" /> : null}
            <span>{rlStatus.text}</span>
          </div>
        )}
      </div>

      {/* Step 3: Register SP2D Pencairan (SIPD) */}
      <RegisterSp2dCard
        tahun={tahun}
        isRealAdmin={profile.realRole === 'admin' && !profile.isLocalAccount}
        onChanged={onDataImported}
      />

      {/* Step 4: Stored Realisasi Overview & Cleanup */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Kelola dan Bersihkan Data Tersimpan</h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Periksa periode bulan tersimpan, hapus data contoh, atau kosongkan seluruh data hasil impor (DPA, Realisasi, Perangkat Daerah, Master Sumber Dana, Kunci SP2D, dan Berita Acara Rekonsiliasi) tanpa menghapus akun pengguna.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(sampleRlCount > 0 || sampleDpaCount > 0) && (
              confirmDeleteKey === 'SAMPLE' ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyDeleteKey === 'SAMPLE'}
                    onClick={() => void handleDeleteSample()}
                    className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    {busyDeleteKey === 'SAMPLE' ? 'Menghapus...' : 'Ya, Hapus Data Contoh'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteKey(null)}
                    className="px-3 py-1.5 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-lg cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteKey('SAMPLE')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Hapus Data Contoh ({sampleRlCount} SP2D)
                </button>
              )
            )}

            {confirmDeleteKey === 'ALL' ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busyDeleteKey === 'ALL'}
                  onClick={() => void handleClearAllImported()}
                  className="px-3 py-1.5 bg-red-700 hover:bg-red-800 text-white text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-50"
                >
                  {busyDeleteKey === 'ALL' ? 'Mengosongkan...' : 'Ya, Hapus Semua Data Impor'}
                </button>
                <button
                  type="button"
                  disabled={busyDeleteKey === 'ALL'}
                  onClick={() => setConfirmDeleteKey(null)}
                  className="px-3 py-1.5 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-lg cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={busyDeleteKey !== null}
                onClick={() => setConfirmDeleteKey('ALL')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-red-300 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Kosongkan Semua Data Impor
              </button>
            )}
          </div>
        </div>

        {cleanupStatus && (
          <div
            className={`flex items-start gap-2 text-xs px-3 py-2.5 rounded-lg border leading-relaxed ${
              cleanupStatus.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : cleanupStatus.type === 'err'
                  ? 'bg-red-50 border-red-200 text-red-700'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            {cleanupStatus.type === 'ok' ? <Check className="w-4 h-4 shrink-0 mt-0.5" /> : cleanupStatus.type === 'err' ? <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" /> : null}
            <span>{cleanupStatus.text}</span>
          </div>
        )}

        {monthGroups.length > 0 && (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
            {monthGroups.map((g) => (
              <div key={g.key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs hover:bg-slate-50">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-semibold text-slate-900">{g.label}</span>
                  <span className="text-slate-600 tabular-nums">{g.ids.length.toLocaleString('id-ID')} baris</span>
                  {g.sampleCount > 0 && (
                    <span className="text-amber-700 font-medium">
                      (termasuk {g.sampleCount} data contoh)
                    </span>
                  )}
                  {g.inBaCount > 0 && (
                    <span className="text-blue-700 font-medium tabular-nums">
                      · {g.inBaCount.toLocaleString('id-ID')} baris terlindungi di Berita Acara
                    </span>
                  )}
                </div>
                {g.inBaCount > 0 ? (
                  <span
                    className="text-[11px] font-medium text-slate-400"
                    title="Hapus draf Berita Acara Rekonsiliasi terkait terlebih dahulu melalui kesepakatan 3 peran"
                  >
                    Terkunci di Berita Acara
                  </span>
                ) : confirmDeleteKey === g.key ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyDeleteKey === g.key}
                      onClick={() => void handleDeleteMonth(g.key, g.label, g.ids)}
                      className="px-2.5 py-1 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-md cursor-pointer disabled:opacity-50"
                    >
                      {busyDeleteKey === g.key ? 'Menghapus...' : 'Konfirmasi Hapus'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteKey(null)}
                      className="px-2.5 py-1 border border-slate-300 bg-white text-slate-700 rounded-md cursor-pointer"
                    >
                      Batal
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteKey(g.key)}
                    className="inline-flex items-center gap-1 text-red-600 hover:text-red-800 font-medium cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Hapus Periode
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ================= MANAJEMEN PENGGUNA & ROLE (ADMIN ONLY) ================= */
interface PenggunaViewProps {
  users: UserProfile[];
  opdList: OpdItem[];
  onRefreshUsers: () => Promise<void>;
}

export function PenggunaView({ users, opdList, onRefreshUsers }: PenggunaViewProps) {
  const [draftRoles, setDraftRoles] = useState<Record<string, UserRole>>({});
  const [draftOpds, setDraftOpds] = useState<Record<string, string>>({});
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Temporary local accounts (login without Google)
  const [localAccounts, setLocalAccounts] = useState<LocalAccountSummary[]>([]);
  const [loadingLocal, setLoadingLocal] = useState(false);
  const [localMsg, setLocalMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [bulkPassword, setBulkPassword] = useState('');
  const [busyBulk, setBusyBulk] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'perbend' | 'kasda' | 'opd'>('opd');
  const [newKodeOpd, setNewKodeOpd] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [busyCreate, setBusyCreate] = useState(false);
  const [busyAccId, setBusyAccId] = useState<string | null>(null);
  const [resetPwId, setResetPwId] = useState<string | null>(null);
  const [resetPwVal, setResetPwVal] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedUser, setCopiedUser] = useState<string | null>(null);

  async function refreshLocal() {
    setLoadingLocal(true);
    try {
      setLocalAccounts(await listLocalAccounts('cermat'));
    } catch (err) {
      setLocalMsg({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memuat akun sementara.' });
    } finally {
      setLoadingLocal(false);
    }
  }

  useEffect(() => {
    void refreshLocal();
  }, []);

  async function handleSave(u: UserProfile) {
    const role = draftRoles[u.uid] ?? u.role;
    const kodeOpd = role === 'opd' ? (draftOpds[u.uid] ?? u.kodeOpd) : '';
    if (role === 'opd' && !kodeOpd) {
      setMsg({ type: 'err', text: 'Pilih Perangkat Daerah untuk pengguna dengan peran Perangkat Daerah (SKPD / OPD).' });
      return;
    }
    const opdObj = opdList.find((o) => o.kodeOpd === kodeOpd);
    setBusyUid(u.uid);
    setMsg(null);
    try {
      await updateUserRole(u.uid, role, kodeOpd, opdObj?.namaOpd || '', u.displayName);
      await onRefreshUsers();
      setMsg({ type: 'ok', text: `Peran ${u.displayName} diperbarui menjadi ${ROLE_LABELS[role]}.` });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memperbarui pengguna.' });
    } finally {
      setBusyUid(null);
    }
  }

  async function handleGenerateAll() {
    if (bulkPassword.length < 6) {
      setLocalMsg({ type: 'err', text: 'Kata sandi sementara minimal 6 karakter.' });
      return;
    }
    setBusyBulk(true);
    setLocalMsg(null);
    try {
      const res = await generateAllLocalAccounts(bulkPassword);
      setLocalAccounts(res.accounts.filter((a) => a.role === 'opd' || a.role === 'perbend' || a.role === 'kasda'));
      setBulkPassword('');
      setLocalMsg({
        type: 'ok',
        text: `${res.createdCount} akun sementara siap dipakai (Perbendaharaan, Kas Daerah, dan ${res.opdCount} Perangkat Daerah).`,
      });
    } catch (err) {
      setLocalMsg({ type: 'err', text: err instanceof Error ? err.message : 'Gagal membuat akun otomatis.' });
    } finally {
      setBusyBulk(false);
    }
  }

  async function handleCreateLocal() {
    if (!newUsername.trim() || newPassword.length < 6) {
      setLocalMsg({ type: 'err', text: 'Isi nama pengguna dan kata sandi minimal 6 karakter.' });
      return;
    }
    if (newRole === 'opd' && !newKodeOpd) {
      setLocalMsg({ type: 'err', text: 'Pilih Perangkat Daerah untuk akun sementara peran Perangkat Daerah.' });
      return;
    }
    setBusyCreate(true);
    setLocalMsg(null);
    try {
      await upsertLocalAccount({
        username: newUsername.trim(),
        password: newPassword,
        displayName: newDisplayName.trim() || undefined,
        role: newRole,
        kodeOpd: newRole === 'opd' ? newKodeOpd : undefined,
      });
      await refreshLocal();
      setLocalMsg({ type: 'ok', text: `Akun sementara "${newUsername.trim().toLowerCase()}" berhasil disimpan.` });
      setNewUsername('');
      setNewPassword('');
      setNewDisplayName('');
    } catch (err) {
      setLocalMsg({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menyimpan akun sementara.' });
    } finally {
      setBusyCreate(false);
    }
  }

  async function handleToggleActive(acc: LocalAccountSummary) {
    setBusyAccId(acc.id);
    setLocalMsg(null);
    try {
      await updateLocalAccount(acc.id, { isActive: !acc.isActive });
      await refreshLocal();
      setLocalMsg({
        type: 'ok',
        text: `Akun ${acc.username} ${!acc.isActive ? 'diaktifkan' : 'dinonaktifkan'}.`,
      });
    } catch (err) {
      setLocalMsg({ type: 'err', text: err instanceof Error ? err.message : 'Gagal mengubah status akun.' });
    } finally {
      setBusyAccId(null);
    }
  }

  async function handleResetPw(acc: LocalAccountSummary) {
    if (resetPwVal.length < 6) {
      setLocalMsg({ type: 'err', text: 'Kata sandi baru minimal 6 karakter.' });
      return;
    }
    setBusyAccId(acc.id);
    setLocalMsg(null);
    try {
      await updateLocalAccount(acc.id, { password: resetPwVal });
      setResetPwId(null);
      setResetPwVal('');
      setLocalMsg({ type: 'ok', text: `Kata sandi akun ${acc.username} diperbarui.` });
    } catch (err) {
      setLocalMsg({ type: 'err', text: err instanceof Error ? err.message : 'Gagal mengganti kata sandi.' });
    } finally {
      setBusyAccId(null);
    }
  }

  async function handleDeleteLocal(acc: LocalAccountSummary) {
    setBusyAccId(acc.id);
    setLocalMsg(null);
    try {
      await deleteLocalAccount(acc.id);
      setConfirmDeleteId(null);
      await refreshLocal();
      setLocalMsg({ type: 'ok', text: `Akun ${acc.username} dihapus.` });
    } catch (err) {
      setLocalMsg({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menghapus akun.' });
    } finally {
      setBusyAccId(null);
    }
  }

  function handleCopyUsername(uname: string) {
    void navigator.clipboard?.writeText(uname);
    setCopiedUser(uname);
    setTimeout(() => setCopiedUser((cur) => (cur === uname ? null : cur)), 1500);
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-slate-500">
          Atur hak akses Administrator Sistem, Perbendaharaan, Kas Daerah, dan isolasi data masing-masing Perangkat Daerah
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">Manajemen Pengguna dan Peran</h1>
      </div>

      {/* Temporary Local Accounts (No Google Login) */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-blue-700" />
              <h2 className="text-base font-semibold text-slate-900">Akun Sementara (Masuk Tanpa Akun Google)</h2>
            </div>
            <p className="text-xs text-slate-600 max-w-2xl">
              Buat nama pengguna dan kata sandi sementara untuk peran <strong>Perbendaharaan</strong>, <strong>Kas Daerah</strong>, serta masing-masing <strong>Perangkat Daerah (SKPD / OPD)</strong> dari peramban lain tanpa akun Google. Peran Administrator Sistem tetap eksklusif melalui masuk dengan Google.
            </p>
          </div>
        </div>

        {localMsg && (
          <div
            className={`flex items-center gap-2 px-4 py-3 rounded-lg border text-sm ${
              localMsg.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {localMsg.type === 'ok' ? <Check className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span>{localMsg.text}</span>
          </div>
        )}

        <div className="grid lg:grid-cols-2 gap-4">
          {/* Bulk 1-Click Generator */}
          <div className="border border-slate-200 rounded-lg p-4 bg-slate-50 space-y-3">
            <div className="text-xs font-semibold text-slate-900">
              Buat Otomatis Semua Peran ({opdList.length + 2} Akun)
            </div>
            <p className="text-xs text-slate-600">
              Otomatis membuat akun <code>perbend</code> (Perbendaharaan), <code>kasda</code> (Kas Daerah), dan satu akun untuk tiap Perangkat Daerah yang ada ({opdList.length} Perangkat Daerah) dengan kata sandi pilihan Anda.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="password"
                value={bulkPassword}
                onChange={(e) => setBulkPassword(e.target.value)}
                placeholder="Kata sandi sementara (minimal 6 karakter)"
                className="flex-1 min-w-[200px] px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              />
              <button
                type="button"
                disabled={busyBulk}
                onClick={() => void handleGenerateAll()}
                className="px-3.5 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-semibold rounded-lg cursor-pointer whitespace-nowrap"
              >
                {busyBulk ? 'Membuat...' : 'Buat Semua Akun'}
              </button>
            </div>
          </div>

          {/* Manual Single Account */}
          <div className="border border-slate-200 rounded-lg p-4 bg-slate-50 space-y-3">
            <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
              <UserPlus className="w-3.5 h-3.5" />
              Tambah / Perbarui Satu Akun
            </div>
            <div className="grid sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="Nama pengguna (mis. kasda_uji)"
                className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              />
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Kata sandi (minimal 6 karakter)"
                className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              />
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as 'perbend' | 'kasda' | 'opd')}
                className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              >
                <option value="perbend">Perbendaharaan</option>
                <option value="kasda">Kas Daerah</option>
                <option value="opd">Perangkat Daerah (SKPD / OPD)</option>
              </select>
              {newRole === 'opd' ? (
                <select
                  value={newKodeOpd}
                  onChange={(e) => setNewKodeOpd(e.target.value)}
                  className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  <option value="">-- Pilih Perangkat Daerah --</option>
                  {opdList.map((o) => (
                    <option key={o.id} value={o.kodeOpd}>
                      {o.kodeOpd} - {o.namaOpd}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={newDisplayName}
                  onChange={(e) => setNewDisplayName(e.target.value)}
                  placeholder="Nama lengkap petugas (opsional)"
                  className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                />
              )}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                disabled={busyCreate}
                onClick={() => void handleCreateLocal()}
                className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-medium rounded-lg cursor-pointer"
              >
                {busyCreate ? 'Menyimpan...' : 'Simpan Akun'}
              </button>
            </div>
          </div>
        </div>

        {/* Temporary accounts table */}
        <div className="border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5 text-left font-semibold">Nama Pengguna</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Peran</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Perangkat Daerah / Nama Petugas</th>
                  <th className="px-4 py-2.5 text-left font-semibold">Status</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Tindakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loadingLocal ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-5 text-center text-slate-500">
                      Memuat daftar akun sementara...
                    </td>
                  </tr>
                ) : localAccounts.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-5 text-center text-slate-500">
                      Belum ada akun sementara. Masukkan kata sandi di atas lalu klik <strong>Buat Semua Akun</strong>.
                    </td>
                  </tr>
                ) : (
                  localAccounts.map((acc) => (
                    <tr key={acc.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-1.5 font-mono text-slate-900 font-semibold">
                          <span>{acc.username}</span>
                          <button
                            type="button"
                            onClick={() => handleCopyUsername(acc.username)}
                            title="Salin nama pengguna"
                            className="text-slate-400 hover:text-blue-700 cursor-pointer"
                          >
                            {copiedUser === acc.username ? (
                              <Check className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">{ROLE_LABELS[acc.role]}</td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {acc.role === 'opd' ? `${acc.kodeOpd} — ${acc.namaOpd}` : acc.displayName}
                      </td>
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          disabled={busyAccId === acc.id}
                          onClick={() => void handleToggleActive(acc)}
                          className={`text-xs font-medium underline-offset-2 hover:underline cursor-pointer ${
                            acc.isActive ? 'text-emerald-700' : 'text-slate-400'
                          }`}
                        >
                          {acc.isActive ? 'Aktif' : 'Nonaktif'}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        {resetPwId === acc.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <input
                              type="password"
                              value={resetPwVal}
                              onChange={(e) => setResetPwVal(e.target.value)}
                              placeholder="Kata sandi baru"
                              className="w-28 px-2 py-1 text-xs border border-slate-300 rounded"
                            />
                            <button
                              type="button"
                              disabled={busyAccId === acc.id}
                              onClick={() => void handleResetPw(acc)}
                              className="px-2 py-1 bg-blue-700 text-white rounded cursor-pointer disabled:opacity-50"
                            >
                              Simpan
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setResetPwId(null);
                                setResetPwVal('');
                              }}
                              className="px-2 py-1 border border-slate-300 rounded cursor-pointer"
                            >
                              Batal
                            </button>
                          </div>
                        ) : confirmDeleteId === acc.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busyAccId === acc.id}
                              onClick={() => void handleDeleteLocal(acc)}
                              className="px-2 py-1 bg-red-600 text-white font-medium rounded cursor-pointer disabled:opacity-50"
                            >
                              Hapus
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 border border-slate-300 rounded cursor-pointer"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => {
                                setResetPwId(acc.id);
                                setResetPwVal('');
                              }}
                              className="text-blue-700 hover:text-blue-900 font-medium cursor-pointer"
                            >
                              Ganti Kata Sandi
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(acc.id)}
                              className="text-red-600 hover:text-red-800 cursor-pointer"
                              title="Hapus akun sementara"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Google Users */}
      <div className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900">Pengguna Akun Google</h2>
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

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3 text-left font-semibold">Nama</th>
                  <th className="px-4 py-3 text-left font-semibold">Surel (Email)</th>
                  <th className="px-4 py-3 text-left font-semibold">Peran</th>
                  <th className="px-4 py-3 text-left font-semibold">Penempatan Perangkat Daerah</th>
                  <th className="px-5 py-3 text-right font-semibold">Simpan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => {
                  const role = draftRoles[u.uid] ?? u.role;
                  const opdVal = draftOpds[u.uid] ?? u.kodeOpd;
                  return (
                    <tr key={u.uid} className="hover:bg-slate-50">
                      <td className="px-5 py-3 font-medium text-slate-900">{u.displayName}</td>
                      <td className="px-4 py-3 text-xs text-slate-600">{u.email}</td>
                      <td className="px-4 py-3">
                        <select
                          value={role}
                          onChange={(e) =>
                            setDraftRoles((prev) => ({ ...prev, [u.uid]: e.target.value as UserRole }))
                          }
                          className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                        >
                          {(Object.keys(ROLE_LABELS) as UserRole[]).map((r) => (
                            <option key={r} value={r}>
                              {ROLE_LABELS[r]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        {role === 'opd' ? (
                          <select
                            value={opdVal}
                            onChange={(e) =>
                              setDraftOpds((prev) => ({ ...prev, [u.uid]: e.target.value }))
                            }
                            className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg max-w-[260px]"
                          >
                            <option value="">-- Pilih Perangkat Daerah --</option>
                            {opdList.map((o) => (
                              <option key={o.id} value={o.kodeOpd}>
                                {o.kodeOpd} - {o.namaOpd}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-xs text-slate-400">Semua Perangkat Daerah / Lintas Unit</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          disabled={busyUid === u.uid}
                          onClick={() => handleSave(u)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-medium rounded-lg cursor-pointer"
                        >
                          <Save className="w-3.5 h-3.5" />
                          {busyUid === u.uid ? 'Menyimpan...' : 'Simpan'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
