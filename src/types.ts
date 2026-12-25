export type TimestampValue = string | null;

export type UserRole = 'pending' | 'admin' | 'opd' | 'perbend' | 'kasda';

export type RekonStatus = 'MENUNGGU' | 'FINAL_OTOMATIS' | 'PERLU_REKON' | 'FINAL_REKON';

export type InputLevel = 'SP2D' | 'SUB_KEGIATAN' | 'REKENING' | 'SISTEM';

export type RiwayatAksi =
  | 'ISI_OPD'
  | 'ISI_PERBEND'
  | 'ISI_KASDA'
  | 'FINAL_OTOMATIS'
  | 'USUL_REKON'
  | 'SETUJU_REKON'
  | 'TOLAK_REKON'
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
  admin: 'Administrator Sistem',
  opd: 'Perangkat Daerah (SKPD / OPD)',
  perbend: 'Perbendaharaan',
  kasda: 'Kas Daerah',
};

export type CermatRole = 'admin' | 'opd' | 'perbend' | 'kasda';
export type LocalAccountRole = 'opd' | 'perbend' | 'kasda';

export function isCermatRole(role: string): boolean {
  return role === 'admin' || role === 'opd' || role === 'perbend' || role === 'kasda';
}

export function isCermatOnlyRole(role: string): boolean {
  return role === 'opd' || role === 'perbend' || role === 'kasda';
}

export const STATUS_LABELS: Record<RekonStatus, string> = {
  MENUNGGU: 'Menunggu Pengisian',
  FINAL_OTOMATIS: 'Final Otomatis',
  PERLU_REKON: 'Perlu Rekonsiliasi',
  FINAL_REKON: 'Final Rekonsiliasi',
};

export const AKSI_LABELS: Record<RiwayatAksi, string> = {
  ISI_OPD: 'Pengisian Perangkat Daerah',
  ISI_PERBEND: 'Pengisian Perbendaharaan',
  ISI_KASDA: 'Pengisian Kas Daerah',
  FINAL_OTOMATIS: 'Penetapan Final Otomatis',
  USUL_REKON: 'Usulan Sumber Dana Final',
  SETUJU_REKON: 'Persetujuan Rekonsiliasi',
  TOLAK_REKON: 'Penolakan Usulan Rekonsiliasi',
  KEPUTUSAN_REKON: 'Keputusan Akhir Rekonsiliasi',
  KUNCI_SP2D: 'Penguncian SP2D',
  BUKA_KUNCI: 'Pembukaan Kunci SP2D',
  BA_REKON: 'Berita Acara Rekonsiliasi',
  IMPOR_DATA: 'Impor Data',
};

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  kodeOpd: string;
  namaOpd: string;
  nip?: string;
  jabatan?: string;
  pangkatGolongan?: string;
  noHp?: string;
  isLocalAccount?: boolean;
  isSimulating?: boolean;
  realRole?: UserRole;
  createdAt?: TimestampValue;
  updatedAt?: TimestampValue;
}

export interface LocalAccountSummary {
  id: string;
  username: string;
  displayName: string;
  role: LocalAccountRole;
  kodeOpd: string;
  namaOpd: string;
  isActive: boolean;
  createdAt?: TimestampValue;
  updatedAt?: TimestampValue;
}

export interface OpdItem {
  id: string;
  kodeOpd: string;
  namaOpd: string;
  createdAt?: TimestampValue;
  updatedAt?: TimestampValue;
}

export interface MasterSumberDana {
  id: string;
  namaSumber: string;
  tahun: number;
  createdAt?: TimestampValue;
  updatedAt?: TimestampValue;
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
  createdAt?: TimestampValue;
  updatedAt?: TimestampValue;
}

export interface RealisasiItem {
  id: string;
  noSp2d: string;
  tanggalSp2d: string;
  tanggalTransfer?: string;
  noSpm?: string;
  tanggalSpm?: string;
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
  usulanSumberDana?: string;
  usulanOlehRole?: string;
  usulanOlehName?: string;
  usulanCatatan?: string;
  persetujuanRoles?: string[];
  opdUpdatedBy: string;
  perbendUpdatedBy: string;
  kasdaUpdatedBy: string;
  rekonUpdatedBy: string;
  createdAt?: TimestampValue;
  updatedAt?: TimestampValue;
}

export type RegisterMatchStatus = 'KLOP' | 'SELISIH' | 'BELUM_ADA_REALISASI';

export interface RegisterSp2dItem {
  id: string;
  noSp2d: string;
  tanggalPembuatan: string;
  tanggalPencairan: string;
  bulan: string;
  bulanIndex: number;
  tahun: number;
  kodeOpd: string;
  unitSkpd: string;
  namaPenerima: string;
  keterangan: string;
  jenisSp2d: string;
  bruto: number;
  realisasiCount: number;
  realisasiTotal: number;
  selisih: number;
  matchStatus: RegisterMatchStatus;
  createdAt?: TimestampValue;
  updatedAt?: TimestampValue;
}

export interface RegisterSp2dSummary {
  totalSp2d: number;
  totalBruto: number;
  totalRealisasiMatched: number;
  klopCount: number;
  selisihCount: number;
  belumRealisasiCount: number;
  byJenis: Array<{
    jenis: string;
    totalSp2d: number;
    totalBruto: number;
    klopCount: number;
    selisihCount: number;
    belumRealisasiCount: number;
  }>;
}

export interface UnmatchedRealisasiSp2d {
  noSp2d: string;
  kodeOpd: string;
  namaOpd: string;
  tanggalSp2d: string;
  bulan: string;
  jenisSp2d: string;
  barisCount: number;
  totalNilai: number;
}

export interface Sp2dLock {
  id: string;
  noSp2d: string;
  kodeOpd: string;
  isLocked: boolean;
  lockedBy: string;
  lockedReason: string;
  createdAt?: TimestampValue;
  updatedAt?: TimestampValue;
}

export interface BaSignerInfo {
  nama: string;
  nip: string;
  jabatan: string;
  pangkatGolongan: string;
  unitKerja: string;
}

export interface BaSigners {
  opd: BaSignerInfo;
  perbend: BaSignerInfo;
  kasda: BaSignerInfo;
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
  statusBa: 'DRAFT' | 'FINAL' | 'DIHAPUS';
  jumlahBaris: number;
  jumlahSamaOtomatis: number;
  jumlahSelisih: number;
  totalNilai: number;
  penandatanganOpd: string;
  penandatanganPerbend: string;
  penandatanganKasda: string;
  penandatanganAdmin: string;
  signers?: BaSigners | null;
  catatan: string;
  createdBy: string;
  sahDiusulkanOlehRole?: string;
  sahDiusulkanOlehName?: string;
  sahPersetujuanRoles?: string[];
  hapusDiusulkanOlehRole?: string;
  hapusDiusulkanOlehName?: string;
  hapusAlasan?: string;
  hapusPersetujuanRoles?: string[];
  deletedAt?: TimestampValue;
  deletedBySummary?: string;
  createdAt?: TimestampValue;
  updatedAt?: TimestampValue;
}

export interface BaRekonItem {
  id: string;
  realisasiId: string;
  noSp2d: string;
  tanggalSp2d?: string;
  tanggalTransfer?: string;
  noSpm?: string;
  tanggalSpm?: string;
  bulan: string;
  kodeOpd: string;
  namaOpd: string;
  kodeSubKeg: string;
  namaSubKeg: string;
  kodeAkun: string;
  namaAkun: string;
  uraian?: string;
  nilaiRealisasi: number;
  dpaSumberDana: string;
  sumberDanaOpd: string;
  sumberDanaPerbend: string;
  sumberDanaKasda: string;
  sumberDanaFinal: string;
  statusRekon: string;
  alasanRekon: string;
  createdAt?: TimestampValue;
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
  createdAt?: TimestampValue;
}

export type ActiveTab =
  | 'dashboard'
  | 'pengisian'
  | 'rekonsiliasi'
  | 'ba-rekon'
  | 'laporan'
  | 'riwayat'
  | 'impor'
  | 'pengguna';

export const LIMITS = {
  kodeOpd: 80,
  namaOpd: 200,
  noSp2d: 120,
  tanggalSp2d: 40,
  tanggalTransfer: 40,
  noSpm: 120,
  tanggalSpm: 40,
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
  nip: 30,
  jabatan: 150,
  pangkatGolongan: 80,
  noHp: 30,
  email: 200,
  lockedReason: 300,
  docId: 128,
} as const;
