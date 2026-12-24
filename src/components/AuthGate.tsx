import { ShieldCheck, FileSpreadsheet, Lock, ArrowRight, LogOut, Clock } from 'lucide-react';
import type { UserProfile } from '../types';

interface LoginScreenProps {
  onLogin: () => void;
  loading: boolean;
  error: string;
}

export function LoginScreen({ onLogin, loading, error }: LoginScreenProps) {
  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <div className="flex-1 max-w-6xl w-full mx-auto px-6 py-12 grid lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-7 space-y-6">
          <div className="text-xs font-medium tracking-wide text-blue-700">
            Cek dan Rekonsiliasi Manajemen Transaksi Berbasis Cloud
          </div>
          <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-tight [text-wrap:balance]">
            CERMAT CLOUD
          </h1>
          <p className="text-base text-slate-600 leading-relaxed max-w-xl">
            Kelola sumber dana realisasi SP2D APBD versi SKPD/OPD, Perbendaharaan, Kasda, dan Final dengan kuncian nomor SP2D. DPA berfungsi sebagai pembanding dan sumber pilihan resmi tanpa ketik bebas.
          </p>

          <div className="grid sm:grid-cols-3 gap-6 pt-4 border-t border-slate-200">
            <div className="space-y-1.5">
              <FileSpreadsheet className="w-5 h-5 text-blue-700" />
              <div className="text-sm font-semibold text-slate-900">Final Otomatis</div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Jika ketiga role memilih sama, status otomatis menjadi Final.
              </p>
            </div>
            <div className="space-y-1.5">
              <ShieldCheck className="w-5 h-5 text-blue-700" />
              <div className="text-sm font-semibold text-slate-900">Riwayat Utuh</div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Isian tiap role tidak diubah saat rekonsiliasi selisih diputuskan.
              </p>
            </div>
            <div className="space-y-1.5">
              <Lock className="w-5 h-5 text-blue-700" />
              <div className="text-sm font-semibold text-slate-900">Isolasi OPD</div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Setiap OPD hanya mengakses data miliknya sendiri sesuai hak akses.
              </p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="bg-white border border-slate-200 rounded-xl p-8 space-y-6">
            <div className="space-y-2">
              <h2 className="text-xl font-semibold text-slate-900">Masuk ke Workspace</h2>
              <p className="text-sm text-slate-600">
                Gunakan akun Google terdaftar untuk mengakses dashboard sesuai role Anda.
              </p>
            </div>

            {error && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {error}
              </div>
            )}

            <button
              type="button"
              onClick={onLogin}
              disabled={loading}
              className="w-full flex items-center justify-center gap-2.5 px-4 py-3 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>{loading ? 'Menghubungkan...' : 'Masuk dengan Google'}</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>

            <div className="pt-4 border-t border-slate-100 text-xs text-slate-500 leading-relaxed space-y-1">
              <div>Role tersedia: Admin · SKPD/OPD · Perbendaharaan · Kasda</div>
              <div>Pengguna baru otomatis menunggu penetapan role oleh Admin.</div>
            </div>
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
          <h1 className="text-lg font-semibold text-slate-900">Menunggu Penetapan Role</h1>
        </div>
        <p className="text-sm text-slate-600 leading-relaxed">
          Akun <strong className="text-slate-900">{profile.email}</strong> telah terdaftar, namun belum ditetapkan role atau OPD oleh Admin sistem.
        </p>
        <div className="text-xs text-slate-500 py-3 border-y border-slate-100 space-y-1">
          <div>Nama: {profile.displayName}</div>
          <div>Status: Menunggu Persetujuan Admin</div>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onRefresh}
            className="flex-1 px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            Cek Status Lagi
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
