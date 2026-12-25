import { useEffect, useState, type FormEvent } from 'react';
import { Building2, CheckCircle2, LogOut, Mail, Shield, UserCheck, X } from 'lucide-react';
import { LIMITS, ROLE_LABELS, type UserProfile } from '../types';
import { updateMyProfile } from '../lib/apiService';

interface ProfileModalProps {
  open: boolean;
  profile: UserProfile;
  onClose: () => void;
  onSaved: (nextProfile: UserProfile) => void;
  onLogout: () => void;
}

export function getInitials(name: string): string {
  const clean = (name || '')
    .replace(/^\[(?:Uji|Simulasi) [^\]]+\]\s*/i, '')
    .replace(/\(Sementara\)/gi, '')
    .trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (!parts.length) return 'PG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function isProfileIncomplete(profile: UserProfile): boolean {
  return !profile.nip?.trim() || !profile.jabatan?.trim();
}

export function ProfileModal({ open, profile, onClose, onSaved, onLogout }: ProfileModalProps) {
  const [displayName, setDisplayName] = useState('');
  const [nip, setNip] = useState('');
  const [jabatan, setJabatan] = useState('');
  const [pangkatGolongan, setPangkatGolongan] = useState('');
  const [noHp, setNoHp] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    if (!open) return;
    const cleanName = profile.displayName.replace(/^\[(?:Uji|Simulasi) [^\]]+\]\s*/i, '').trim();
    setDisplayName(cleanName);
    setNip(profile.nip || '');
    setJabatan(profile.jabatan || '');
    setPangkatGolongan(profile.pangkatGolongan || '');
    setNoHp(profile.noHp || '');
    setError('');
    setSuccess('');
  }, [open, profile]);

  if (!open) return null;

  const isLocal = !!profile.isLocalAccount;
  const incomplete = isProfileIncomplete(profile);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');

    const cleanNama = displayName.trim();
    const cleanNip = nip.replace(/\s+/g, '').trim();
    const cleanHp = noHp.trim();

    if (cleanNama.length < 2) {
      setError('Nama lengkap wajib diisi (minimal 2 karakter).');
      return;
    }
    if (cleanNip && !/^\d{6,25}$/.test(cleanNip)) {
      setError('NIP harus berisi angka saja (contoh: 198501012010011001).');
      return;
    }
    if (cleanHp && cleanHp.replace(/\D/g, '').length < 8) {
      setError('Nomor Telepon / WhatsApp minimal 8 digit.');
      return;
    }

    setSaving(true);
    try {
      const updated = await updateMyProfile({
        displayName: cleanNama,
        nip: cleanNip,
        jabatan: jabatan.trim(),
        pangkatGolongan: pangkatGolongan.trim(),
        noHp: cleanHp,
      });
      onSaved(updated);
      setSuccess('Data profil berhasil disimpan.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan data profil.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg bg-white rounded-xl border border-slate-200 shadow-xl overflow-hidden">
        {/* Header */}
        <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-blue-600 text-white font-bold text-sm flex items-center justify-center shrink-0">
              {getInitials(profile.displayName)}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate">{profile.displayName}</div>
              <div className="text-xs text-slate-300 truncate">{profile.email}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup profil"
            className="text-slate-400 hover:text-white p-1 rounded-md cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Account Info Summary */}
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-600">
          <div className="flex items-center gap-2 min-w-0">
            <Shield className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="truncate">
              Peran: <strong className="text-slate-800">{ROLE_LABELS[profile.role]}</strong>
            </span>
          </div>
          <div className="flex items-center gap-2 min-w-0">
            <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="truncate">
              Jenis Akun: <strong className="text-slate-800">{isLocal ? 'Sementara (Lokal)' : 'Google'}</strong>
            </span>
          </div>
          {profile.role === 'opd' && (profile.namaOpd || profile.kodeOpd) && (
            <div className="flex items-center gap-2 sm:col-span-2 min-w-0">
              <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span className="truncate">
                Perangkat Daerah: <strong className="text-slate-800">{profile.kodeOpd} — {profile.namaOpd}</strong>
              </span>
            </div>
          )}
        </div>

        {/* Form */}
        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
          {profile.isSimulating && (
            <div className="p-2.5 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg">
              Anda sedang berada dalam mode Simulasi Peran. Perubahan profil tetap disimpan pada akun Administrator asli Anda.
            </div>
          )}

          {incomplete && !success && (
            <div className="p-2.5 text-xs text-blue-900 bg-blue-50 border border-blue-200 rounded-lg flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-blue-700 shrink-0" />
              <span>Lengkapi Nama Lengkap, Nomor Induk Pegawai (NIP), dan Jabatan agar tercantum resmi pada riwayat serta Berita Acara Rekonsiliasi.</span>
            </div>
          )}

          {error && (
            <div className="p-2.5 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-lg">
              {error}
            </div>
          )}

          {success && (
            <div className="p-2.5 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{success}</span>
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nama Lengkap <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={LIMITS.displayName}
                required
                placeholder="Contoh: Hendra Wijaya, S.E."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nomor Induk Pegawai (NIP)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={nip}
                  onChange={(e) => setNip(e.target.value.replace(/[^\d\s]/g, ''))}
                  maxLength={LIMITS.nip}
                  placeholder="198501012010011001"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nomor Telepon / WhatsApp</label>
                <input
                  type="tel"
                  value={noHp}
                  onChange={(e) => setNoHp(e.target.value)}
                  maxLength={LIMITS.noHp}
                  placeholder="0812xxxxxxxx"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Jabatan</label>
                <input
                  type="text"
                  value={jabatan}
                  onChange={(e) => setJabatan(e.target.value)}
                  maxLength={LIMITS.jabatan}
                  placeholder="Bendahara Pengeluaran"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Pangkat / Golongan</label>
                <input
                  type="text"
                  value={pangkatGolongan}
                  onChange={(e) => setPangkatGolongan(e.target.value)}
                  maxLength={LIMITS.pangkatGolongan}
                  placeholder="Penata / III.c"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                />
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onLogout();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Keluar
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                {saving ? 'Menyimpan...' : 'Simpan Profil'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
