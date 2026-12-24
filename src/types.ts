import type { Timestamp } from 'firebase/firestore';

export type UserRole = 'pending' | 'admin' | 'opd' | 'perbend' | 'kasda';

export type RekonStatus = 'MENUNGGU' | 'FINAL_OTOMATIS' | 'PERLU_REKON' | 'FINAL_REKON';

export type InputLevel = 'SP2D' | 'SUB_KEGIATAN' | 'REKENING' | 'SISTEM';

export type RiwayatAksi =
  | 'ISI_OPD'
  | 'ISI_PERBEND'
  | 'ISI_KASDA'
  | 'FINAL_OTOMATIS'
  | 'KEPUTUSAN_REKON'
  | 'KUNCI_SP2D'
  | 'BUKA_KUNCI'
  | 'BA_REKON'
  | 'IMPOR_DATA';

export const MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

export type MonthName = (typeof MONTHS)[number];

export const ROLE_LABELS: Record<UserRole, string> = {
  pending: 'Menunggu Persetujuan',
  admin: 'Admin Sistem',
  opd: 'SKPD / OPD',
  perbend: 'Perbendaharaan',
  kasda: 'Kasda',
};

export const STATUS_LABELS: Record<RekonStatus, string> = {
  MENUNGGU: 'Menunggu',
  FINAL_OTOMATIS: 'Final Otomatis',
  PERLU_REKON: 'Perlu Rekon',
  FINAL_REKON: 'Final Rekon',
};

export const AKSI_LABELS: Record<RiwayatAksi, string> = {
  ISI_OPD: 'Isian OPD',
  ISI_PERBEND: 'Isian Perbend',
  ISI_KASDA: 'Isian Kasda',
  FINAL_OTOMATIS: 'Final Otomatis',
  KEPUTUSAN_REKON: 'Keputusan Rekon',
  KUNCI_SP2D: 'Kunci SP2D',
  BUKA_KUNCI: 'Buka Kunci SP2D',
  BA_REKON: 'Buat BA Rekon',
  IMPOR_DATA: 'Impor Data',
};

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  kodeOpd: string;
  namaOpd: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface OpdItem {
  id: string;
  kodeOpd: string;
  namaOpd: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface MasterSumberDana {
  id: string;
  namaSumber: string;
  tahun: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface DpaItem {
  id: string;
  kodeOpd: string;
  namaOpd: string;
  kodeSubKeg: string;
  namaSubKeg: string;
  kodeAkun: string;
  namaAkun: string;
  sumberDana: string;
  pagu: number;
  tahun: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface RealisasiItem {
  id: string;
  noSp2d: string;
  tanggalSp2d: string;
  bulan: MonthName;
  bulanIndex: number;
  tahun: number;
  kodeOpd: string;
  namaOpd: string;
  kodeSubKeg: string;
  namaSubKeg: string;
  kodeAkun: string;
  namaAkun: string;
  uraian: string;
  nilaiRealisasi: number;
  dpaSumberDana: string;
  dpaSources: string[];
  sumberDanaOpd: string;
  sumberDanaPerbend: string;
  sumberDanaKasda: string;
  sumberDanaFinal: string;
  statusRekon: RekonStatus;
  isLocked: boolean;
  baRekonId: string;
  catatanRekon: string;
  opdUpdatedBy: string;
  perbendUpdatedBy: string;
  kasdaUpdatedBy: string;
  rekonUpdatedBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Sp2dLock {
  id: string;
  noSp2d: string;
  kodeOpd: string;
  isLocked: boolean;
  lockedBy: string;
  lockedReason: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface BaRekon {
  id: string;
  nomorBa: string;
  judul: string;
  tanggalBa: string;
  bulan: string;
  tahun: number;
  kodeOpd: string;
  namaOpd: string;
  statusBa: 'DRAFT' | 'FINAL';
  jumlahBaris: number;
  jumlahSamaOtomatis: number;
  jumlahSelisih: number;
  totalNilai: number;
  penandatanganOpd: string;
  penandatanganPerbend: string;
  penandatanganKasda: string;
  penandatanganAdmin: string;
  catatan: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface BaRekonItem {
  id: string;
  realisasiId: string;
  noSp2d: string;
  bulan: string;
  kodeOpd: string;
  namaOpd: string;
  kodeSubKeg: string;
  namaSubKeg: string;
  kodeAkun: string;
  namaAkun: string;
  nilaiRealisasi: number;
  dpaSumberDana: string;
  sumberDanaOpd: string;
  sumberDanaPerbend: string;
  sumberDanaKasda: string;
  sumberDanaFinal: string;
  statusRekon: string;
  alasanRekon: string;
  createdAt?: Timestamp;
}

export interface RiwayatLog {
  id: string;
  realisasiId: string;
  noSp2d: string;
  kodeOpd: string;
  aksi: RiwayatAksi;
  levelPengisian: InputLevel;
  nilaiLama: string;
  nilaiBaru: string;
  catatan: string;
  actorUid: string;
  actorName: string;
  actorRole: string;
  createdAt?: Timestamp;
}

export type ActiveTab =
  | 'dashboard'
  | 'pengisian'
  | 'rekonsiliasi'
  | 'ba-rekon'
  | 'laporan'
  | 'riwayat'
  | 'impor'
  | 'pengguna'
  | 'klasik';

export const LIMITS = {
  kodeOpd: 80,
  namaOpd: 200,
  noSp2d: 120,
  tanggalSp2d: 40,
  kodeSubKeg: 100,
  namaSubKeg: 300,
  kodeAkun: 100,
  namaAkun: 300,
  uraian: 500,
  sumberDana: 200,
  dpaSumberDana: 400,
  catatan: 500,
  catatanBa: 1000,
  nomorBa: 120,
  judulBa: 200,
  penandatangan: 150,
  displayName: 150,
  email: 200,
  lockedReason: 300,
  docId: 128,
} as const;
