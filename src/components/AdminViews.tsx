import { useMemo, useState } from 'react';
import { Upload, Check, AlertCircle, Database, FileSpreadsheet, Save, Trash2 } from 'lucide-react';
import {
  MONTHS,
  ROLE_LABELS,
  type DpaItem,
  type OpdItem,
  type RealisasiItem,
  type UserProfile,
  type UserRole,
} from '../types';
import { parseDpaExcel, parseRealisasiExcel, processClassicCombined } from '../lib/excelEngine';
import {
  deleteRealisasiByIds,
  deleteSampleDataset,
  importDpaToFirestore,
  importRealisasiToFirestore,
  updateUserRole,
} from '../lib/firestoreService';

/* ================= IMPOR DATA (ADMIN ONLY) ================= */
interface ImporDataViewProps {
  profile: UserProfile;
  dpaItems: DpaItem[];
  realisasi: RealisasiItem[];
  onDataImported: () => Promise<void>;
  onSeedSample: () => Promise<void>;
  seeding: boolean;
}

export function ImporDataView({
  profile,
  dpaItems,
  realisasi,
  onDataImported,
  onSeedSample,
  seeding,
}: ImporDataViewProps) {
  const [tahun, setTahun] = useState<number>(new Date().getFullYear());
  const [dpaStatus, setDpaStatus] = useState<{ type: 'ok' | 'err' | 'info'; text: string } | null>(null);
  const [rlStatus, setRlStatus] = useState<{ type: 'ok' | 'err' | 'info'; text: string } | null>(null);
  const [cleanupStatus, setCleanupStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busyDpa, setBusyDpa] = useState(false);
  const [busyRl, setBusyRl] = useState(false);
  const [busyDeleteKey, setBusyDeleteKey] = useState<string | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);

  const sampleRlCount = useMemo(
    () => realisasi.filter((r) => r.id.startsWith('rl_sample_')).length,
    [realisasi],
  );
  const sampleDpaCount = useMemo(
    () => dpaItems.filter((d) => d.id.startsWith('dpa_smp_')).length,
    [dpaItems],
  );

  const monthGroups = useMemo(() => {
    const map = new Map<string, { label: string; tahun: number; bulanIndex: number; ids: string[]; sampleCount: number }>();
    for (const r of realisasi) {
      const key = `${r.tahun}-${String(r.bulanIndex).padStart(2, '0')}`;
      const cur = map.get(key) || {
        label: `${r.bulan} ${r.tahun}`,
        tahun: r.tahun,
        bulanIndex: r.bulanIndex,
        ids: [],
        sampleCount: 0,
      };
      cur.ids.push(r.id);
      if (r.id.startsWith('rl_sample_')) cur.sampleCount++;
      map.set(key, cur);
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([key, val]) => ({ key, ...val }));
  }, [realisasi]);

  async function handleDpaUpload(file: File | undefined) {
    if (!file) return;
    if (!/\.xlsx$/i.test(file.name)) {
      setDpaStatus({ type: 'err', text: 'File harus berformat .xlsx.' });
      return;
    }
    if (!Number.isFinite(tahun) || tahun < 2000 || tahun > 2100) {
      setDpaStatus({ type: 'err', text: 'Tahun anggaran harus antara 2000 dan 2100.' });
      return;
    }
    setBusyDpa(true);
    setDpaStatus({ type: 'info', text: 'Membaca dan menyimpan data DPA ke database...' });
    try {
      const parsed = await parseDpaExcel(file, tahun);
      const res = await importDpaToFirestore(
        parsed.rows,
        parsed.opds,
        parsed.sources,
        profile,
        (text) => setDpaStatus({ type: 'info', text }),
      );
      await onDataImported();
      setDpaStatus({
        type: 'ok',
        text: `Berhasil impor ${res.dpaCount.toLocaleString('id-ID')} baris DPA, ${res.opdCount} OPD, dan ${res.sourceCount} pilihan Master Sumber Dana.`,
      });
    } catch (err) {
      setDpaStatus({ type: 'err', text: err instanceof Error ? err.message : 'Gagal impor DPA.' });
    } finally {
      setBusyDpa(false);
    }
  }

  async function handleRealisasiUpload(file: File | undefined) {
    if (!file) return;
    if (!/\.xlsx$/i.test(file.name)) {
      setRlStatus({ type: 'err', text: 'File harus berformat .xlsx.' });
      return;
    }
    setBusyRl(true);
    setRlStatus({ type: 'info', text: 'Membaca laporan realisasi & mendeteksi bulan dari kolom tanggal...' });
    try {
      const parsed = await parseRealisasiExcel(file, tahun);
      const res = await importRealisasiToFirestore(
        parsed.rows,
        parsed.opds,
        dpaItems,
        profile,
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
        notes.push('Kolom Nomor SP2D tidak ditemukan sehingga dibuatkan kode SP2D otomatis.');
      }
      if (parsed.emptyDateRows > 0) {
        notes.push(`${parsed.emptyDateRows} baris tanpa tanggal mengikuti tanggal terdekat yang valid.`);
      }
      setRlStatus({
        type: 'ok',
        text: `Berhasil impor ${res.imported.toLocaleString('id-ID')} baris realisasi. ${notes.join(' ')}`,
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
      await deleteSampleDataset(profile);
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
      const deleted = await deleteRealisasiByIds(ids, label, profile);
      await onDataImported();
      setConfirmDeleteKey(null);
      setCleanupStatus({ type: 'ok', text: `${deleted.toLocaleString('id-ID')} baris realisasi periode ${label} berhasil dihapus.` });
    } catch (err) {
      setCleanupStatus({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menghapus data bulan tersebut.' });
    } finally {
      setBusyDeleteKey(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">Khusus Admin · Data DPA menjadi sumber dropdown & pembanding</p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">Impor Data Excel ke Sistem</h1>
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
            <h2 className="text-base font-semibold text-slate-900">1. Impor Rekap Sumber Dana / DPA (Pembanding)</h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Mengisi daftar OPD, referensi DPA per sub kegiatan/rekening, dan daftar dropdown sumber dana resmi.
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

        <label className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium rounded-lg cursor-pointer transition-colors">
          <Upload className="w-4 h-4" />
          <span>{busyDpa ? 'Memproses DPA...' : 'Pilih File Rekap Sumber Dana (.xlsx)'}</span>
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
            className={`flex items-center gap-2 text-xs px-3 py-2.5 rounded-lg border ${
              dpaStatus.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : dpaStatus.type === 'err'
                  ? 'bg-red-50 border-red-200 text-red-700'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
          >
            {dpaStatus.type === 'ok' ? <Check className="w-4 h-4 shrink-0" /> : dpaStatus.type === 'err' ? <AlertCircle className="w-4 h-4 shrink-0" /> : null}
            <span>{dpaStatus.text}</span>
          </div>
        )}
      </div>

      {/* Step 2: Realisasi */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">2. Impor Laporan Realisasi SP2D</h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Bulan dan tahun otomatis dibaca dari kolom tanggal di dalam file Excel (mendukung file gabungan lintas bulan, format DD/MM/YYYY maupun MM/DD/YYYY). DPA dipasangkan hanya sebagai pembanding.
          </p>
        </div>

        <label className="inline-flex items-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-lg cursor-pointer transition-colors">
          <FileSpreadsheet className="w-4 h-4" />
          <span>{busyRl ? 'Memproses Realisasi...' : 'Pilih File Laporan Realisasi (.xlsx)'}</span>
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

      {/* Step 3: Stored Realisasi Overview & Cleanup */}
      {(monthGroups.length > 0 || sampleDpaCount > 0) && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Data Realisasi Tersimpan per Periode</h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Periksa periode bulan yang saat ini tersimpan di database. Jika ada data contoh atau hasil impor bulan yang keliru, Anda dapat menghapusnya di sini.
              </p>
            </div>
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
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold rounded-lg cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Hapus Data Contoh ({sampleRlCount} SP2D)
                </button>
              )
            )}
          </div>

          {cleanupStatus && (
            <div
              className={`flex items-center gap-2 text-xs px-3 py-2.5 rounded-lg border ${
                cleanupStatus.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {cleanupStatus.type === 'ok' ? <Check className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
              <span>{cleanupStatus.text}</span>
            </div>
          )}

          {monthGroups.length > 0 && (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
              {monthGroups.map((g) => (
                <div key={g.key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs hover:bg-slate-50">
                  <div className="flex items-center gap-3">
                    <span className="font-semibold text-slate-900">{g.label}</span>
                    <span className="text-slate-600 tabular-nums">{g.ids.length.toLocaleString('id-ID')} baris</span>
                    {g.sampleCount > 0 && (
                      <span className="text-amber-700 font-medium">
                        (termasuk {g.sampleCount} data contoh)
                      </span>
                    )}
                  </div>
                  {confirmDeleteKey === g.key ? (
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
      )}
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

  async function handleSave(u: UserProfile) {
    const role = draftRoles[u.uid] ?? u.role;
    const kodeOpd = role === 'opd' ? (draftOpds[u.uid] ?? u.kodeOpd) : '';
    if (role === 'opd' && !kodeOpd) {
      setMsg({ type: 'err', text: 'Pilih OPD/SKPD untuk pengguna dengan role SKPD/OPD.' });
      return;
    }
    const opdObj = opdList.find((o) => o.kodeOpd === kodeOpd);
    setBusyUid(u.uid);
    setMsg(null);
    try {
      await updateUserRole(u.uid, role, kodeOpd, opdObj?.namaOpd || '', u.displayName);
      await onRefreshUsers();
      setMsg({ type: 'ok', text: `Role ${u.displayName} diperbarui menjadi ${ROLE_LABELS[role]}.` });
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memperbarui pengguna.' });
    } finally {
      setBusyUid(null);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs font-medium text-slate-500">
          Atur hak akses Admin, Perbendaharaan, Kasda, dan isolasi SKPD/OPD
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">Manajemen Pengguna & Role</h1>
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

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-5 py-3 text-left font-semibold">Nama</th>
                <th className="px-4 py-3 text-left font-semibold">Email</th>
                <th className="px-4 py-3 text-left font-semibold">Role</th>
                <th className="px-4 py-3 text-left font-semibold">Penempatan OPD</th>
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
                          <option value="">-- Pilih OPD --</option>
                          {opdList.map((o) => (
                            <option key={o.id} value={o.kodeOpd}>
                              {o.kodeOpd} - {o.namaOpd}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-xs text-slate-400">Semua OPD / Lintas Unit</span>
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
                        {busyUid === u.uid ? '...' : 'Simpan'}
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
  );
}

/* ================= MODE KLASIK: PROSES EXCEL 1 SHEET AB/AC ================= */
export function KlasikView() {
  const [dpaFile, setDpaFile] = useState<File | null>(null);
  const [monthFiles, setMonthFiles] = useState<(File | null)[]>(() => new Array(12).fill(null));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  async function handleRun() {
    if (!dpaFile) return;
    setBusy(true);
    setStatus(null);
    try {
      const res = await processClassicCombined(dpaFile, monthFiles);
      const warn = res.warnings.length ? ` Catatan: ${res.warnings.join('; ')}.` : '';
      setStatus({
        type: 'ok',
        text: `Selesai. ${res.monthsCount} bulan digabung ke 1 sheet "Laporan Tahunan" (AB Sumber Dana, AC Bulan). Cocok: ${res.totalMatched}, tidak ditemukan: ${res.totalUnmatched}.${warn}`,
      });
    } catch (err) {
      setStatus({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memproses Excel.' });
    } finally {
      setBusy(false);
    }
  }

  const hasAnyMonth = monthFiles.some(Boolean);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-medium text-slate-500">Utilitas cepat bawaan (tanpa menyimpan ke database)</p>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 mt-0.5">Proses Excel Cepat (1 Sheet AB/AC)</h1>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">1. Rekap Sumber Dana (.xlsx)</h2>
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 px-4 py-2 border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-sm font-medium rounded-lg cursor-pointer">
            <Upload className="w-4 h-4" />
            Pilih File Rekap Sumber Dana
            <input
              type="file"
              accept=".xlsx"
              hidden
              onChange={(e) => setDpaFile(e.target.files?.[0] || null)}
            />
          </label>
          <span className="text-xs text-slate-600">{dpaFile ? dpaFile.name : 'Belum ada file'}</span>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">2. Laporan Realisasi per Bulan (.xlsx)</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {MONTHS.map((m, i) => (
            <div key={m} className="border border-slate-200 rounded-lg p-3 bg-slate-50/70 space-y-2">
              <div className="text-xs font-semibold text-slate-900">{m}</div>
              <label className="inline-block px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-50 rounded-md cursor-pointer">
                Pilih File
                <input
                  type="file"
                  accept=".xlsx"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setMonthFiles((prev) => {
                      const next = [...prev];
                      next[i] = f;
                      return next;
                    });
                  }}
                />
              </label>
              <div className="text-[11px] text-slate-500 truncate">{monthFiles[i]?.name || 'Belum ada file'}</div>
            </div>
          ))}
        </div>

        <button
          type="button"
          disabled={!dpaFile || !hasAnyMonth || busy}
          onClick={handleRun}
          className="px-4 py-2.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-medium rounded-lg cursor-pointer"
        >
          {busy ? 'Memproses...' : 'Proses & Unduh Gabungan (1 Sheet)'}
        </button>

        {status && (
          <div
            className={`text-xs px-3 py-2.5 rounded-lg border ${
              status.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {status.text}
          </div>
        )}
      </div>
    </div>
  );
}
