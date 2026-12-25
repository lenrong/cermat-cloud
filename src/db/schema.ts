import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import type { BaSigners } from '../types.ts';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull(),
  role: text('role').notNull().default('pending'),
  kodeOpd: text('kode_opd').notNull().default(''),
  namaOpd: text('nama_opd').notNull().default(''),
  nip: text('nip').notNull().default(''),
  jabatan: text('jabatan').notNull().default(''),
  pangkatGolongan: text('pangkat_golongan').notNull().default(''),
  noHp: text('no_hp').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const opdList = pgTable(
  'opd_list',
  {
    id: text('id').primaryKey(),
    kodeOpd: text('kode_opd').notNull(),
    namaOpd: text('nama_opd').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('opd_list_kode_opd_uidx').on(t.kodeOpd)],
);

export const masterSumberDana = pgTable(
  'master_sumber_dana',
  {
    id: text('id').primaryKey(),
    namaSumber: text('nama_sumber').notNull(),
    tahun: integer('tahun').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('master_sumber_tahun_nama_uidx').on(t.tahun, t.namaSumber)],
);

export const dpaItems = pgTable(
  'dpa_items',
  {
    id: text('id').primaryKey(),
    kodeOpd: text('kode_opd').notNull().default(''),
    namaOpd: text('nama_opd').notNull().default(''),
    kodeSubKeg: text('kode_sub_keg').notNull().default(''),
    namaSubKeg: text('nama_sub_keg').notNull().default(''),
    kodeAkun: text('kode_akun').notNull().default(''),
    namaAkun: text('nama_akun').notNull().default(''),
    sumberDana: text('sumber_dana').notNull(),
    pagu: doublePrecision('pagu').notNull().default(0),
    tahun: integer('tahun').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('dpa_items_kode_opd_idx').on(t.kodeOpd),
    index('dpa_items_tahun_idx').on(t.tahun),
    index('dpa_items_tahun_kode_opd_idx').on(t.tahun, t.kodeOpd),
  ],
);

export const realisasi = pgTable(
  'realisasi',
  {
    id: text('id').primaryKey(),
    noSp2d: text('no_sp2d').notNull(),
    tanggalSp2d: text('tanggal_sp2d').notNull().default(''),
    tanggalTransfer: text('tanggal_transfer').notNull().default(''),
    noSpm: text('no_spm').notNull().default(''),
    tanggalSpm: text('tanggal_spm').notNull().default(''),
    bulan: text('bulan').notNull(),
    bulanIndex: integer('bulan_index').notNull(),
    tahun: integer('tahun').notNull(),
    kodeOpd: text('kode_opd').notNull(),
    namaOpd: text('nama_opd').notNull().default(''),
    kodeSubKeg: text('kode_sub_keg').notNull().default(''),
    namaSubKeg: text('nama_sub_keg').notNull().default(''),
    kodeAkun: text('kode_akun').notNull().default(''),
    namaAkun: text('nama_akun').notNull().default(''),
    uraian: text('uraian').notNull().default(''),
    nilaiRealisasi: doublePrecision('nilai_realisasi').notNull().default(0),
    dpaSumberDana: text('dpa_sumber_dana').notNull().default(''),
    dpaSources: jsonb('dpa_sources').$type<string[]>().notNull().default([]),
    sumberDanaOpd: text('sumber_dana_opd').notNull().default(''),
    sumberDanaPerbend: text('sumber_dana_perbend').notNull().default(''),
    sumberDanaKasda: text('sumber_dana_kasda').notNull().default(''),
    sumberDanaFinal: text('sumber_dana_final').notNull().default(''),
    statusRekon: text('status_rekon').notNull().default('MENUNGGU'),
    isLocked: boolean('is_locked').notNull().default(false),
    baRekonId: text('ba_rekon_id').notNull().default(''),
    catatanRekon: text('catatan_rekon').notNull().default(''),
    usulanSumberDana: text('usulan_sumber_dana').notNull().default(''),
    usulanOlehRole: text('usulan_oleh_role').notNull().default(''),
    usulanOlehName: text('usulan_oleh_name').notNull().default(''),
    usulanCatatan: text('usulan_catatan').notNull().default(''),
    persetujuanRoles: jsonb('persetujuan_roles').$type<string[]>().notNull().default([]),
    opdUpdatedBy: text('opd_updated_by').notNull().default(''),
    perbendUpdatedBy: text('perbend_updated_by').notNull().default(''),
    kasdaUpdatedBy: text('kasda_updated_by').notNull().default(''),
    rekonUpdatedBy: text('rekon_updated_by').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('realisasi_kode_opd_idx').on(t.kodeOpd),
    index('realisasi_tahun_bulan_idx').on(t.tahun, t.bulanIndex),
    index('realisasi_tahun_kode_opd_idx').on(t.tahun, t.kodeOpd),
    index('realisasi_no_sp2d_idx').on(t.noSp2d),
    index('realisasi_status_rekon_idx').on(t.statusRekon),
  ],
);

export const sp2dLocks = pgTable(
  'sp2d_locks',
  {
    id: text('id').primaryKey(),
    noSp2d: text('no_sp2d').notNull(),
    kodeOpd: text('kode_opd').notNull(),
    isLocked: boolean('is_locked').notNull().default(false),
    lockedBy: text('locked_by').notNull(),
    lockedReason: text('locked_reason').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('sp2d_locks_no_sp2d_uidx').on(t.noSp2d)],
);

export const baRekon = pgTable(
  'ba_rekon',
  {
    id: text('id').primaryKey(),
    nomorBa: text('nomor_ba').notNull(),
    judul: text('judul').notNull(),
    tanggalBa: text('tanggal_ba').notNull(),
    bulan: text('bulan').notNull(),
    tahun: integer('tahun').notNull(),
    kodeOpd: text('kode_opd').notNull().default(''),
    namaOpd: text('nama_opd').notNull().default(''),
    statusBa: text('status_ba').notNull().default('DRAFT'),
    jumlahBaris: integer('jumlah_baris').notNull().default(0),
    jumlahSamaOtomatis: integer('jumlah_sama_otomatis').notNull().default(0),
    jumlahSelisih: integer('jumlah_selisih').notNull().default(0),
    totalNilai: doublePrecision('total_nilai').notNull().default(0),
    penandatanganOpd: text('penandatangan_opd').notNull().default(''),
    penandatanganPerbend: text('penandatangan_perbend').notNull().default(''),
    penandatanganKasda: text('penandatangan_kasda').notNull().default(''),
    penandatanganAdmin: text('penandatangan_admin').notNull().default(''),
    signers: jsonb('signers').$type<BaSigners | null>().default(null),
    catatan: text('catatan').notNull().default(''),
    createdBy: text('created_by').notNull(),
    sahDiusulkanOlehRole: text('sah_diusulkan_oleh_role').notNull().default(''),
    sahDiusulkanOlehName: text('sah_diusulkan_oleh_name').notNull().default(''),
    sahPersetujuanRoles: jsonb('sah_persetujuan_roles').$type<string[]>().notNull().default([]),
    hapusDiusulkanOlehRole: text('hapus_diusulkan_oleh_role').notNull().default(''),
    hapusDiusulkanOlehName: text('hapus_diusulkan_oleh_name').notNull().default(''),
    hapusAlasan: text('hapus_alasan').notNull().default(''),
    hapusPersetujuanRoles: jsonb('hapus_persetujuan_roles').$type<string[]>().notNull().default([]),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deletedBySummary: text('deleted_by_summary').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('ba_rekon_kode_opd_idx').on(t.kodeOpd),
    index('ba_rekon_tahun_kode_opd_idx').on(t.tahun, t.kodeOpd),
  ],
);

export const baRekonItems = pgTable(
  'ba_rekon_items',
  {
    id: text('id').primaryKey(),
    baRekonId: text('ba_rekon_id')
      .notNull()
      .references(() => baRekon.id, { onDelete: 'cascade' }),
    realisasiId: text('realisasi_id').notNull(),
    noSp2d: text('no_sp2d').notNull(),
    tanggalSp2d: text('tanggal_sp2d').notNull().default(''),
    tanggalTransfer: text('tanggal_transfer').notNull().default(''),
    noSpm: text('no_spm').notNull().default(''),
    tanggalSpm: text('tanggal_spm').notNull().default(''),
    bulan: text('bulan').notNull(),
    kodeOpd: text('kode_opd').notNull(),
    namaOpd: text('nama_opd').notNull().default(''),
    kodeSubKeg: text('kode_sub_keg').notNull().default(''),
    namaSubKeg: text('nama_sub_keg').notNull().default(''),
    kodeAkun: text('kode_akun').notNull().default(''),
    namaAkun: text('nama_akun').notNull().default(''),
    uraian: text('uraian').notNull().default(''),
    nilaiRealisasi: doublePrecision('nilai_realisasi').notNull().default(0),
    dpaSumberDana: text('dpa_sumber_dana').notNull().default(''),
    sumberDanaOpd: text('sumber_dana_opd').notNull().default(''),
    sumberDanaPerbend: text('sumber_dana_perbend').notNull().default(''),
    sumberDanaKasda: text('sumber_dana_kasda').notNull().default(''),
    sumberDanaFinal: text('sumber_dana_final').notNull().default(''),
    statusRekon: text('status_rekon').notNull(),
    alasanRekon: text('alasan_rekon').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('ba_rekon_items_ba_id_idx').on(t.baRekonId),
    index('ba_rekon_items_kode_opd_idx').on(t.kodeOpd),
  ],
);

export const riwayat = pgTable(
  'riwayat',
  {
    id: text('id').primaryKey(),
    realisasiId: text('realisasi_id').notNull().default(''),
    noSp2d: text('no_sp2d').notNull().default(''),
    kodeOpd: text('kode_opd').notNull().default(''),
    aksi: text('aksi').notNull(),
    levelPengisian: text('level_pengisian').notNull(),
    nilaiLama: text('nilai_lama').notNull().default(''),
    nilaiBaru: text('nilai_baru').notNull().default(''),
    catatan: text('catatan').notNull().default(''),
    actorUid: text('actor_uid').notNull(),
    actorName: text('actor_name').notNull(),
    actorRole: text('actor_role').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('riwayat_kode_opd_idx').on(t.kodeOpd),
    index('riwayat_created_at_idx').on(t.createdAt),
  ],
);

export const localAccounts = pgTable(
  'local_accounts',
  {
    id: text('id').primaryKey(),
    username: text('username').notNull(),
    passwordHash: text('password_hash').notNull(),
    displayName: text('display_name').notNull(),
    role: text('role').notNull(),
  kodeOpd: text('kode_opd').notNull().default(''),
  namaOpd: text('nama_opd').notNull().default(''),
  nip: text('nip').notNull().default(''),
  jabatan: text('jabatan').notNull().default(''),
  pangkatGolongan: text('pangkat_golongan').notNull().default(''),
  noHp: text('no_hp').notNull().default(''),
  isActive: boolean('is_active').notNull().default(true),
  createdBy: text('created_by').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('local_accounts_username_uidx').on(t.username),
    index('local_accounts_role_idx').on(t.role),
  ],
);

export const localSessions = pgTable(
  'local_sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    accountId: text('account_id')
      .notNull()
      .references(() => localAccounts.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('local_sessions_account_id_idx').on(t.accountId),
    index('local_sessions_expires_at_idx').on(t.expiresAt),
  ],
);

export const registerSp2d = pgTable(
  'register_sp2d',
  {
    id: text('id').primaryKey(),
    noSp2d: text('no_sp2d').notNull(),
    tanggalPembuatan: text('tanggal_pembuatan').notNull().default(''),
    tanggalPencairan: text('tanggal_pencairan').notNull().default(''),
    bulan: text('bulan').notNull().default(''),
    bulanIndex: integer('bulan_index').notNull().default(0),
    tahun: integer('tahun').notNull(),
    kodeOpd: text('kode_opd').notNull().default(''),
    unitSkpd: text('unit_skpd').notNull().default(''),
    namaPenerima: text('nama_penerima').notNull().default(''),
    keterangan: text('keterangan').notNull().default(''),
    jenisSp2d: text('jenis_sp2d').notNull().default(''),
    bruto: doublePrecision('bruto').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('register_sp2d_no_sp2d_uidx').on(t.noSp2d),
    index('register_sp2d_tahun_jenis_idx').on(t.tahun, t.jenisSp2d),
    index('register_sp2d_kode_opd_idx').on(t.kodeOpd),
  ],
);
