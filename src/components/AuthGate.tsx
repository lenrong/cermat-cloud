import { useState, type FormEvent } from 'react';
import { ShieldCheck, FileSpreadsheet, Lock, ArrowRight, LogOut, Clock, KeyRound, Calendar } from 'lucide-react';
import type { UserProfile } from '../types';
import { PerbendaharaanLogo } from './PerbendaharaanLogo';

interface LoginScreenProps {
  onLogin: () => void;
  onLocalLogin: (username: string, password: string) => Promise<void>;
  loading: boolean;
  error: string;
  selectedTahun: string;
  availableYears: number[];
  onChangeTahun: (tahun: string) => void;
  onBackToPortal?: () => void;
}

export function LoginScreen({
  onLogin,
  onLocalLogin,
  loading,
  error,
  selectedTahun,
  availableYears,
  onChangeTahun,
  onBackToPortal,
}: LoginScreenProps) {
  const [mode, setMode] = useState<'google' | 'local'>('google');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [localError, setLocalError] = useState('');
  const [localBusy, setLocalBusy] = useState(false);

  async function handleLocalSubmit(e: FormEvent) {
    e.preventDefault();
    setLocalError('');
    if (!username.trim() || !password) {
      setLocalError('Nama pengguna dan kata sandi wajib diisi.');
      return;
    }
    setLocalBusy(true);
    try {
      await onLocalLogin(username.trim(), password);
      setPassword('');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Gagal masuk dengan akun sementara.');
    } finally {
      setLocalBusy(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      {onBackToPortal && (
        <div className="bg-slate-900 text-white px-6 py-3 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2.5 font-semibold">
            <PerbendaharaanLogo className="w-7 h-7 shrink-0" />
            <span>CERMAT CLOUD — Portal Perbendaharaan BPKAD Mamuju</span>
          </div>
          <button
            type="button"
            onClick={onBackToPortal}
            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 rounded-lg font-medium transition-colors cursor-pointer"
          >
            ← Kembali ke Portal Utama
          </button>
        </div>
      )}
      <div className="flex-1 max-w-6xl w-full mx-auto px-6 py-12 grid lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-7 space-y-6">
          <div className="text-xs font-medium tracking-wide text-blue-700">
            Cek dan Rekonsiliasi Manajemen Transaksi Berbasis Cloud
          </div>
          <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-tight [text-wrap:balance]">
            CERMAT CLOUD
          </h1>
          <p className="text-base text-slate-600 leading-relaxed max-w-xl">
            Kelola sumber dana realisasi Surat Perintah Pencairan Dana (SP2D) APBD versi Perangkat Daerah (SKPD/OPD), Perbendaharaan, Kas Daerah, dan Keputusan Final dengan mekanisme penguncian nomor SP2D.
          </p>

          <div className="grid sm:grid-cols-3 gap-6 pt-4 border-t border-slate-200">
            <div className="space-y-1.5">
              <FileSpreadsheet className="w-5 h-5 text-blue-700" />
              <div className="text-sm font-semibold text-slate-900">Penetapan Final Otomatis</div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Apabila ketiga pihak memilih sumber dana yang sama, status transaksi otomatis ditetapkan sebagai Final.
              </p>
            </div>
            <div className="space-y-1.5">
              <ShieldCheck className="w-5 h-5 text-blue-700" />
              <div className="text-sm font-semibold text-slate-900">Rekam Jejak Utuh</div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Isian masing-masing pihak tetap tersimpan utuh sebagai jejak audit saat rekonsiliasi selisih diputuskan.
              </p>
            </div>
            <div className="space-y-1.5">
              <Lock className="w-5 h-5 text-blue-700" />
              <div className="text-sm font-semibold text-slate-900">Isolasi Perangkat Daerah</div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Setiap Perangkat Daerah hanya mengakses data transaksi pada unit kerjanya sesuai kewenangan.
              </p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="bg-white border border-slate-200 rounded-xl p-8 space-y-5">
            <div className="space-y-1.5">
              <h2 className="text-xl font-semibold text-slate-900">Masuk ke Ruang Kerja</h2>
              <p className="text-sm text-slate-600">
                Pilih Tahun Anggaran, lalu masuk menggunakan akun Google atau akun sementara dari Administrator Sistem.
              </p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="login-tahun-anggaran" className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Calendar className="w-3.5 h-3.5 text-blue-700" />
                <span>Tahun Anggaran</span>
              </label>
              <select
                id="login-tahun-anggaran"
                value={selectedTahun}
                onChange={(e) => onChangeTahun(e.target.value)}
                className="w-full px-3 py-2 text-sm font-medium text-slate-900 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
              >
                <option value="ALL">Semua Tahun Anggaran</option>
                {availableYears.map((y) => (
                  <option key={y} value={String(y)}>
                    Tahun Anggaran {y}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 border-b border-slate-200 text-xs font-medium">
              <button
                type="button"
                onClick={() => {
                  setMode('google');
                  setLocalError('');
                }}
                className={`py-2.5 border-b-2 transition-colors cursor-pointer ${
                  mode === 'google'
                    ? 'border-blue-700 text-blue-700 font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                Akun Google
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('local');
                  setLocalError('');
                }}
                className={`py-2.5 border-b-2 transition-colors cursor-pointer ${
                  mode === 'local'
                    ? 'border-blue-700 text-blue-700 font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                Akun Sementara
              </button>
            </div>

            {mode === 'google' ? (
              <div className="space-y-4">
                {error && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                    {error}
                  </div>
                )}

                <button
                  type="button"
                  onClick={onLogin}
                  disabled={loading}
                  className="w-full flex items-center justify-center gap-2.5 px-4 py-3 disabled:opacity-60 bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>{loading ? 'Menghubungkan...' : 'Masuk dengan Google'}</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>

                <div className="pt-3 border-t border-slate-100 text-xs text-slate-500 leading-relaxed space-y-1">
                  <div>Peran tersedia: Administrator Sistem · Perangkat Daerah (SKPD/OPD) · Perbendaharaan · Kas Daerah</div>
                  <div>Pengguna baru otomatis menunggu penetapan peran oleh Administrator Sistem.</div>
                </div>
              </div>
            ) : (
              <form onSubmit={(e) => void handleLocalSubmit(e)} className="space-y-4">
                {(localError || error) && (
                  <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                    {localError || error}
                  </div>
                )}

                <div className="space-y-1.5">
                  <label htmlFor="local-username" className="block text-xs font-medium text-slate-700">
                    Nama Pengguna
                  </label>
                  <input
                    id="local-username"
                    type="text"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Contoh: perbend, kasda, opd_1_01_01"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="local-password" className="block text-xs font-medium text-slate-700">
                    Kata Sandi
                  </label>
                  <input
                    id="local-password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan kata sandi dari Administrator"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <button
                  type="submit"
                  disabled={localBusy}
                  className="w-full flex items-center justify-center gap-2 px-4 py-3 disabled:opacity-60 bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <KeyRound className="w-4 h-4 shrink-0" />
                  <span>{localBusy ? 'Memverifikasi...' : 'Masuk Akun Sementara'}</span>
                </button>

                <div className="pt-3 border-t border-slate-100 text-xs text-slate-500 leading-relaxed">
                  Akun sementara dibuat dan dikelola oleh Administrator pada menu <strong>Manajemen Pengguna &amp; Peran</strong> (khusus Perbendaharaan, Kas Daerah, dan Perangkat Daerah).
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
      <footer className="max-w-6xl w-full mx-auto px-6 py-5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span>CERMAT CLOUD — Cek dan Rekonsiliasi Manajemen Transaksi Berbasis Cloud</span>
        <span className="font-medium text-slate-700">© lenrong_ganteng</span>
      </footer>
    </div>
  );
}

interface PendingScreenProps {
  profile: UserProfile;
  onLogout: () => void;
  onRefresh: () => void;
}

export function PendingApprovalScreen({ profile, onLogout, onRefresh }: PendingScreenProps) {
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-8 space-y-5">
        <div className="flex items-center gap-3 text-amber-700">
          <Clock className="w-5 h-5 shrink-0" />
          <h1 className="text-lg font-semibold text-slate-900">Menunggu Penetapan Peran</h1>
        </div>
        <p className="text-sm text-slate-600 leading-relaxed">
          Akun <strong className="text-slate-900">{profile.email}</strong> telah terdaftar, namun belum ditetapkan peran atau Perangkat Daerah oleh Administrator Sistem.
        </p>
        <div className="text-xs text-slate-500 py-3 border-y border-slate-100 space-y-1">
          <div>Nama Lengkap: {profile.displayName}</div>
          <div>Status: Menunggu Persetujuan Administrator</div>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onRefresh}
            className="flex-1 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            Periksa Status Kembali
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-4 py-2 border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <LogOut className="w-4 h-4" />
            Keluar
          </button>
        </div>
        <div className="pt-2 text-center text-[11px] text-slate-400">
          CERMAT CLOUD · © lenrong_ganteng
        </div>
      </div>
    </div>
  );
}
