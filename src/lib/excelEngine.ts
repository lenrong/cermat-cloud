import ExcelJS from 'exceljs';
import {
  AKSI_LABELS,
  LIMITS,
  MONTHS,
  ROLE_LABELS,
  STATUS_LABELS,
  type BaRekon,
  type BaRekonItem,
  type DpaItem,
  type MonthName,
  type RealisasiItem,
  type RiwayatLog,
  type UserRole,
} from '../types';
import { clampStr, formatDateTimeIndo, hashKey, sanitizeDocId } from './reconcile';

/* ================= SHARED EXCEL HELPERS ================= */
function norm(v: unknown): string {
  return String(v == null ? '' : v)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}
function cleanCode(v: unknown): string {
  return String(v == null ? '' : v)
    .toUpperCase()
    .replace(/\s+/g, '')
    .trim();
}
function cleanName(v: unknown): string {
  return String(v == null ? '' : v)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const SUMMARY_LABELS = new Set([
  'jumlah',
  'total',
  'subtotal',
  'sub total',
  'grand total',
  'jumlah total',
  'jumlah seluruhnya',
  'total keseluruhan',
]);

function isSummaryText(v: string): boolean {
  const n = cleanName(v);
  return !!n && SUMMARY_LABELS.has(n);
}

function toStr(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'object') {
    const obj = v as Record<string, unknown>;
    if (Array.isArray(obj.richText)) {
      return obj.richText.map((x) => String((x as { text?: unknown }).text ?? '')).join('');
    }
    if ('result' in obj) return toStr(obj.result);
    if ('text' in obj) return String(obj.text).trim();
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    return '';
  }
  return String(v).trim();
}

function toNum(v: unknown): number {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'object') {
    const obj = v as Record<string, unknown>;
    if ('result' in obj) return toNum(obj.result);
  }
  const s = String(v).replace(/[^\d.,-]/g, '').trim();
  if (!s) return 0;
  if (s.includes(',') && s.includes('.')) {
    const lastComma = s.lastIndexOf(',');
    const lastDot = s.lastIndexOf('.');
    if (lastComma > lastDot) {
      return Number(s.replace(/\./g, '').replace(',', '.')) || 0;
    }
    return Number(s.replace(/,/g, '')) || 0;
  }
  if (s.includes(',') && !s.includes('.')) {
    const parts = s.split(',');
    if (parts[1] && parts[1].length <= 2) {
      return Number(s.replace(',', '.')) || 0;
    }
    return Number(s.replace(/,/g, '')) || 0;
  }
  if (s.includes('.') && !s.includes(',')) {
    const dots = (s.match(/\./g) || []).length;
    if (dots > 1) {
      return Number(s.replace(/\./g, '')) || 0;
    }
  }
  return Number(s) || 0;
}

function simplifyValue(v: unknown): ExcelJS.CellValue {
  if (v == null) return '';
  if (typeof v === 'object') {
    const obj = v as Record<string, unknown>;
    if (Array.isArray(obj.richText)) {
      return obj.richText.map((x) => String((x as { text?: unknown }).text ?? '')).join('');
    }
    if ('result' in obj) return simplifyValue(obj.result);
    if ('text' in obj) return String(obj.text);
    if (v instanceof Date) return v;
    return '';
  }
  return v as ExcelJS.CellValue;
}

function decodeRef(ref: string): { r: number; c: number } | null {
  const m = /^([A-Z]+)(\d+)$/i.exec(String(ref).trim());
  if (!m) return null;
  let c = 0;
  for (const ch of m[1].toUpperCase()) c = c * 26 + (ch.charCodeAt(0) - 64);
  return { r: parseInt(m[2], 10), c };
}

function buildMergeMap(ws: ExcelJS.Worksheet): Map<string, string> {
  const map = new Map<string, string>();
  const merges: string[] = [];
  try {
    const raw = (ws as unknown as { _merges?: Record<string, unknown> })._merges;
    if (raw && typeof raw === 'object') {
      for (const k in raw) merges.push(k);
    }
    if (!merges.length && ws.model && Array.isArray(ws.model.merges)) {
      for (const x of ws.model.merges) merges.push(String(x));
    }
  } catch {
    // ignore merge parsing failure
  }
  for (const m of merges) {
    const parts = String(m).split(':');
    const a = decodeRef(parts[0]);
    const b = parts[1] ? decodeRef(parts[1]) : a;
    if (!a || !b) continue;
    for (let r = a.r; r <= b.r; r++) {
      for (let c = a.c; c <= b.c; c++) {
        map.set(`${r},${c}`, `${a.r},${a.c}`);
      }
    }
  }
  return map;
}

function cv(ws: ExcelJS.Worksheet, r: number, c: number, mm: Map<string, string>): unknown {
  const m = mm.get(`${r},${c}`);
  if (m) {
    const [rr, cc] = m.split(',').map(Number);
    return ws.getCell(rr, cc).value;
  }
  return ws.getCell(r, c).value;
}

type HeaderKey =
  | 'noSp2d'
  | 'tanggalSp2d'
  | 'tanggalTransfer'
  | 'noSpm'
  | 'tanggalSpm'
  | 'kodeOpd'
  | 'kodeUnit'
  | 'namaOpd'
  | 'kodeSubKeg'
  | 'namaSubKeg'
  | 'kodeAkun'
  | 'namaAkun'
  | 'sumberDana'
  | 'uraian'
  | 'nilai';

const HEADER_MATCHERS: Record<HeaderKey, (h: string) => boolean> = {
  noSp2d: (h) => h.includes('sp2d') && (h.includes('no') || h.includes('nomor')),
  tanggalSp2d: (h) => h.includes('sp2d') && (h.includes('tgl') || h.includes('tanggal')),
  tanggalTransfer: (h) => h.includes('transfer') && (h.includes('tgl') || h.includes('tanggal')),
  noSpm: (h) => h.includes('spm') && (h.includes('no') || h.includes('nomor')),
  tanggalSpm: (h) => h.includes('spm') && (h.includes('tgl') || h.includes('tanggal')),
  kodeOpd: (h) => h.includes('kode') && (h.includes('perangkat') || h.includes('opd') || h.includes('skpd')),
  kodeUnit: (h) => h.includes('kode') && h.includes('unit') && !h.includes('perangkat'),
  namaOpd: (h) => !h.includes('kode') && (h.includes('perangkatdaerah') || h === 'opd' || h === 'skpd' || h.includes('namaopd') || h.includes('namaskpd')),
  kodeSubKeg: (h) => h.includes('kode') && h.includes('sub') && h.includes('kegiatan'),
  namaSubKeg: (h) => !h.includes('kode') && h.includes('sub') && h.includes('kegiatan'),
  kodeAkun: (h) => h.includes('kode') && (h.includes('akun') || h.includes('rekening')),
  namaAkun: (h) => !h.includes('kode') && (h.includes('akun') || h.includes('rekening')),
  sumberDana: (h) => h.includes('sumberdana') && !h.includes('kode'),
  uraian: (h) => h.includes('uraian') || h.includes('keterangan') || h.includes('keperluan'),
  nilai: (h) => h.includes('nilai') || h.includes('realisasi') || h.includes('jumlah') || h.includes('total') || h.includes('pagu') || h.includes('nominal'),
};

interface DetectedHeader {
  row: number;
  cols: Partial<Record<HeaderKey, number>>;
  fallbackDateCol?: number;
  score: number;
}

function pickFallbackDateColumn(vals: string[]): number {
  const match = (fn: (v: string) => boolean) => vals.findIndex((v) => v && fn(v));
  // Priority 1: Settlement / cash / payment / transaction date (excluding transfer/sp2d already matched)
  let idx = match(
    (v) =>
      (v.includes('tgl') || v.includes('tanggal')) &&
      (v.includes('cair') ||
        v.includes('bayar') ||
        v.includes('transaksi') ||
        v.includes('buku') ||
        v.includes('realisasi') ||
        v.includes('bukti')),
  );
  if (idx >= 0) return idx + 1;
  // Priority 2: Generic date columns, excluding administrative doc dates (DPA/SPD/SK/Kontrak/SPP/SPM/Simpan/Lahir/Cetak)
  idx = match(
    (v) =>
      (v.includes('tanggal') || v === 'tgl' || v === 'date') &&
      !v.includes('dpa') &&
      !v.includes('spd') &&
      !v.includes('kontrak') &&
      !v.includes('spp') &&
      !v.includes('spm') &&
      !v.includes('simpan') &&
      !v.includes('lahir') &&
      !v.includes('cetak') &&
      !v.includes('sk'),
  );
  if (idx >= 0) return idx + 1;
  return -1;
}

function pickNilaiColumn(vals: string[]): number {
  const match = (fn: (v: string) => boolean) => vals.findIndex((v) => v && fn(v));
  // Explicit priority for SIPD headers: Nilai Realisasi > Realisasi > Pagu > Nilai SP2D > generic
  let idx = match((v) => v === 'nilairealisasi');
  if (idx >= 0) return idx + 1;
  idx = match((v) => v.includes('nilairealisasi'));
  if (idx >= 0) return idx + 1;
  idx = match((v) => v === 'pagu' || v.includes('nilaipagu'));
  if (idx >= 0) return idx + 1;
  idx = match((v) => v.includes('nilaisp2d'));
  if (idx >= 0) return idx + 1;
  idx = match((v) => v.includes('nominal') || v.includes('jumlah') || (v.includes('nilai') && !v.includes('setoran') && !v.includes('spd')));
  if (idx >= 0) return idx + 1;
  idx = match((v) => HEADER_MATCHERS.nilai(v));
  return idx >= 0 ? idx + 1 : -1;
}

function pickUraianColumn(vals: string[]): number {
  const match = (fn: (v: string) => boolean) => vals.findIndex((v) => v && fn(v));
  let idx = match((v) => v === 'keterangandokumen' || v.includes('keterangandokumen'));
  if (idx >= 0) return idx + 1;
  idx = match((v) => HEADER_MATCHERS.uraian(v));
  return idx >= 0 ? idx + 1 : -1;
}

function detectHeader(ws: ExcelJS.Worksheet, mm: Map<string, string>, maxScan = 50): DetectedHeader | null {
  const limit = Math.min(ws.rowCount || 0, maxScan);
  let best: DetectedHeader | null = null;

  for (let r = 1; r <= limit; r++) {
    let row: ExcelJS.Row;
    try {
      row = ws.getRow(r);
    } catch {
      continue;
    }
    const cc = Math.min(Math.max(row.cellCount || 0, ws.columnCount || 0, 10), 80);
    const vals: string[] = [];
    for (let c = 1; c <= cc; c++) vals.push(norm(toStr(cv(ws, r, c, mm))));

    const found: Partial<Record<HeaderKey, number>> = {};
    let score = 0;
    (Object.keys(HEADER_MATCHERS) as HeaderKey[]).forEach((k) => {
      if (k === 'nilai') {
        const col = pickNilaiColumn(vals);
        if (col > 0) {
          found[k] = col;
          score++;
        }
        return;
      }
      if (k === 'uraian') {
        const col = pickUraianColumn(vals);
        if (col > 0) {
          found[k] = col;
          score++;
        }
        return;
      }
      const i = vals.findIndex((v) => v && HEADER_MATCHERS[k](v));
      if (i >= 0) {
        found[k] = i + 1;
        score++;
      }
    });

    const fallbackCol = pickFallbackDateColumn(vals);
    const fallbackDateCol = fallbackCol > 0 ? fallbackCol : undefined;
    if (fallbackDateCol && !found.tanggalTransfer && !found.tanggalSp2d) {
      score++;
    }

    const hasSub = !!(found.kodeSubKeg || found.namaSubKeg);
    const hasAkun = !!(found.kodeAkun || found.namaAkun);
    const hasOpd = !!(found.kodeOpd || found.kodeUnit || found.namaOpd);
    if (!hasSub || !hasAkun || !hasOpd) continue;
    if (!best || score > best.score) best = { row: r, cols: found, fallbackDateCol, score };
  }
  return best;
}

export function triggerDownload(buf: ArrayBuffer | Uint8Array, filename: string): void {
  const blob = new Blob([buf as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/* ================= DPA IMPORT PARSER ================= */
export interface ParsedDpaRow {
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
}

export async function parseDpaExcel(
  file: File,
  tahun: number,
): Promise<{
  rows: ParsedDpaRow[];
  opds: { id: string; kodeOpd: string; namaOpd: string }[];
  sources: { id: string; namaSumber: string; tahun: number }[];
}> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets[0];
  if (!ws) throw new Error('File Excel tidak memiliki sheet.');
  const mm = buildMergeMap(ws);
  const hdr = detectHeader(ws, mm);
  if (!hdr || !hdr.cols.sumberDana) {
    throw new Error(
      'Header Rekap Sumber Dana / DPA tidak dikenali. Pastikan ada kolom Perangkat Daerah/OPD, Sub Kegiatan, Akun/Rekening, dan Sumber Dana.',
    );
  }

  const c = hdr.cols;
  const opdCol = c.kodeOpd || c.kodeUnit || null;
  const rowsMap = new Map<string, ParsedDpaRow>();
  const opdMap = new Map<string, { id: string; kodeOpd: string; namaOpd: string }>();
  const sourceSet = new Set<string>();

  for (let r = hdr.row + 1; r <= ws.rowCount; r++) {
    const kOpd = clampStr(opdCol ? toStr(cv(ws, r, opdCol, mm)) : '', LIMITS.kodeOpd);
    const nOpd = clampStr(c.namaOpd ? toStr(cv(ws, r, c.namaOpd, mm)) : '', LIMITS.namaOpd);
    const kSub = clampStr(c.kodeSubKeg ? toStr(cv(ws, r, c.kodeSubKeg, mm)) : '', LIMITS.kodeSubKeg);
    const nSub = clampStr(c.namaSubKeg ? toStr(cv(ws, r, c.namaSubKeg, mm)) : '', LIMITS.namaSubKeg);
    const kAk = clampStr(c.kodeAkun ? toStr(cv(ws, r, c.kodeAkun, mm)) : '', LIMITS.kodeAkun);
    const nAk = clampStr(c.namaAkun ? toStr(cv(ws, r, c.namaAkun, mm)) : '', LIMITS.namaAkun);
    const sd = clampStr(c.sumberDana ? toStr(cv(ws, r, c.sumberDana, mm)) : '', LIMITS.sumberDana);
    const pagu = c.nilai ? toNum(cv(ws, r, c.nilai, mm)) : 0;

    if (!sd) continue;
    // Skip Excel summary rows (e.g. "Jumlah", "Total", "Grand Total")
    if (isSummaryText(kOpd) || isSummaryText(nOpd) || isSummaryText(kSub) || isSummaryText(kAk) || isSummaryText(sd)) {
      continue;
    }
    const effectiveOpdCode = kOpd || sanitizeDocId(nOpd || 'UMUM', LIMITS.kodeOpd);
    const dedupKey = `${tahun}|${cleanCode(effectiveOpdCode)}|${cleanCode(kSub)}|${cleanCode(kAk)}|${cleanName(sd)}`;
    const id = sanitizeDocId(`dpa_${hashKey(dedupKey)}`, LIMITS.docId);

    const existing = rowsMap.get(id);
    if (existing) {
      existing.pagu += pagu;
    } else {
      rowsMap.set(id, {
        id,
        kodeOpd: effectiveOpdCode,
        namaOpd: nOpd || effectiveOpdCode,
        kodeSubKeg: kSub,
        namaSubKeg: nSub,
        kodeAkun: kAk,
        namaAkun: nAk,
        sumberDana: sd,
        pagu,
        tahun,
      });
    }

    if (effectiveOpdCode) {
      const opdId = sanitizeDocId(`opd_${hashKey(cleanCode(effectiveOpdCode))}`, LIMITS.docId);
      if (!opdMap.has(opdId)) {
        opdMap.set(opdId, {
          id: opdId,
          kodeOpd: effectiveOpdCode,
          namaOpd: nOpd || effectiveOpdCode,
        });
      }
    }
    sourceSet.add(sd);
  }

  const rows = Array.from(rowsMap.values());
  if (!rows.length) throw new Error('Tidak ada baris data sumber dana DPA yang terbaca.');

  const sources = Array.from(sourceSet)
    .sort((a, b) => a.localeCompare(b))
    .map((namaSumber) => ({
      id: sanitizeDocId(`sd_${tahun}_${hashKey(cleanName(namaSumber))}`, LIMITS.docId),
      namaSumber,
      tahun,
    }));

  return {
    rows,
    opds: Array.from(opdMap.values()).sort((a, b) => a.kodeOpd.localeCompare(b.kodeOpd)),
    sources,
  };
}

/* ================= REALISASI SP2D IMPORT PARSER ================= */
export interface ParsedRealisasiRow {
  id: string;
  noSp2d: string;
  tanggalSp2d: string;
  tanggalTransfer: string;
  noSpm: string;
  tanggalSpm: string;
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
}

const MONTH_TEXT_MAP: { tokens: string[]; index: number }[] = [
  { tokens: ['januari', 'january', 'jan'], index: 1 },
  { tokens: ['februari', 'february', 'feb'], index: 2 },
  { tokens: ['maret', 'march', 'mar'], index: 3 },
  { tokens: ['april', 'apr'], index: 4 },
  { tokens: ['mei', 'may'], index: 5 },
  { tokens: ['juni', 'june', 'jun'], index: 6 },
  { tokens: ['juli', 'july', 'jul'], index: 7 },
  { tokens: ['agustus', 'august', 'agt', 'agu', 'aug'], index: 8 },
  { tokens: ['september', 'sept', 'sep'], index: 9 },
  { tokens: ['oktober', 'october', 'okt', 'oct'], index: 10 },
  { tokens: ['november', 'nov'], index: 11 },
  { tokens: ['desember', 'december', 'des', 'dec'], index: 12 },
];

function formatIsoDate(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function unwrapExcelValue(raw: unknown): unknown {
  if (raw && typeof raw === 'object' && !(raw instanceof Date)) {
    const obj = raw as Record<string, unknown>;
    if ('result' in obj) return unwrapExcelValue(obj.result);
    if ('text' in obj) return unwrapExcelValue(obj.text);
    if (Array.isArray(obj.richText)) {
      return obj.richText.map((x) => String((x as { text?: unknown }).text ?? '')).join('');
    }
    return null;
  }
  return raw;
}

function detectDateOrder(
  ws: ExcelJS.Worksheet,
  mm: Map<string, string>,
  startRow: number,
  col: number,
): 'DMY' | 'MDY' {
  let dmyEvidence = 0;
  let mdyEvidence = 0;
  const maxScan = Math.min(ws.rowCount, startRow + 500);
  for (let r = startRow; r <= maxScan; r++) {
    const val = unwrapExcelValue(cv(ws, r, col, mm));
    if (typeof val !== 'string') continue;
    const s = val.trim();
    const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:\s.*)?$/.exec(s);
    if (!m) continue;
    const first = Number(m[1]);
    const second = Number(m[2]);
    if (first > 12 && second >= 1 && second <= 12) dmyEvidence++;
    if (second > 12 && first >= 1 && first <= 12) mdyEvidence++;
  }
  if (mdyEvidence > dmyEvidence) return 'MDY';
  return 'DMY';
}

function parseExcelDate(
  raw: unknown,
  fallbackYear: number,
  order: 'DMY' | 'MDY' = 'DMY',
): { iso: string; bulan: MonthName; bulanIndex: number; tahun: number } | null {
  const val = unwrapExcelValue(raw);
  if (val == null || val === '') return null;

  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    // Round to nearest minute to avoid ExcelJS serial float drift (e.g. 2026-01-31T23:59:59.999Z)
    const rounded = new Date(Math.round(val.getTime() / 60000) * 60000);
    const year = rounded.getUTCFullYear();
    const monthIndex = rounded.getUTCMonth() + 1;
    const day = rounded.getUTCDate();
    if (year >= 2000 && year <= 2100 && monthIndex >= 1 && monthIndex <= 12) {
      return { iso: formatIsoDate(year, monthIndex, day), bulan: MONTHS[monthIndex - 1], bulanIndex: monthIndex, tahun: year };
    }
    return null;
  }

  if (typeof val === 'number' && Number.isFinite(val) && val > 30000 && val < 80000) {
    const utcMs = Math.round((val - 25569) * 86400 * 1000);
    const rounded = new Date(Math.round(utcMs / 60000) * 60000);
    const year = rounded.getUTCFullYear();
    const monthIndex = rounded.getUTCMonth() + 1;
    const day = rounded.getUTCDate();
    if (year >= 2000 && year <= 2100 && monthIndex >= 1 && monthIndex <= 12) {
      return { iso: formatIsoDate(year, monthIndex, day), bulan: MONTHS[monthIndex - 1], bulanIndex: monthIndex, tahun: year };
    }
  }

  const s = String(val).trim();
  if (!s) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/.exec(s);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const monthIndex = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (year >= 2000 && year <= 2100 && monthIndex >= 1 && monthIndex <= 12 && day >= 1 && day <= 31) {
      return { iso: formatIsoDate(year, monthIndex, day), bulan: MONTHS[monthIndex - 1], bulanIndex: monthIndex, tahun: year };
    }
  }

  // DD/MM/YYYY or MM/DD/YYYY (auto-detected per column)
  const sepMatch = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:\s.*)?$/.exec(s);
  if (sepMatch) {
    const first = Number(sepMatch[1]);
    const second = Number(sepMatch[2]);
    let year = Number(sepMatch[3]);
    if (year < 100) year += 2000;
    const day = order === 'MDY' ? second : first;
    const monthIndex = order === 'MDY' ? first : second;
    if (year >= 2000 && year <= 2100 && monthIndex >= 1 && monthIndex <= 12 && day >= 1 && day <= 31) {
      return { iso: formatIsoDate(year, monthIndex, day), bulan: MONTHS[monthIndex - 1], bulanIndex: monthIndex, tahun: year };
    }
  }

  // Text month name e.g. "18 Februari 2026", "24-Feb-26", or "Mei 2026"
  const lower = s.toLowerCase();
  for (const entry of MONTH_TEXT_MAP) {
    const foundToken = entry.tokens.find((tok) => new RegExp(`(^|[^a-z])${tok}([^a-z]|$)`).test(lower));
    if (foundToken) {
      const yearMatch = /\b(20\d{2})\b/.exec(lower);
      const year = yearMatch ? Number(yearMatch[1]) : fallbackYear;
      const dayMatch = /\b(\d{1,2})\b/.exec(lower);
      const day = dayMatch && Number(dayMatch[1]) >= 1 && Number(dayMatch[1]) <= 31 ? Number(dayMatch[1]) : 1;
      return {
        iso: formatIsoDate(year, entry.index, day),
        bulan: MONTHS[entry.index - 1],
        bulanIndex: entry.index,
        tahun: year,
      };
    }
  }

  return null;
}

export async function parseRealisasiExcel(
  file: File,
  fallbackTahun: number,
): Promise<{
  rows: ParsedRealisasiRow[];
  opds: { id: string; kodeOpd: string; namaOpd: string }[];
  hasNoSp2dCol: boolean;
  hasDateCol: boolean;
  monthSummary: string[];
  emptyDateRows: number;
  detectedDateColName: string;
  detectedDateOrder: 'DMY' | 'MDY';
  sampleDates: string[];
}> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());

  interface DraftRow {
    seq: number;
    kOpd: string;
    nOpd: string;
    kSub: string;
    nSub: string;
    kAk: string;
    nAk: string;
    rawSp2d: string;
    rawNoSpm: string;
    tanggalSp2dIso: string;
    tanggalTransferIso: string;
    tanggalSpmIso: string;
    rawDateStr: string;
    uraian: string;
    nilaiRealisasi: number;
    parsedMonthDate: { iso: string; bulan: MonthName; bulanIndex: number; tahun: number } | null;
  }

  const drafts: DraftRow[] = [];
  let hasNoSp2dCol = false;
  let hasDateCol = false;
  let detectedDateColName = '';
  let detectedDateOrder: 'DMY' | 'MDY' = 'DMY';
  let firstValidDate: { iso: string; bulan: MonthName; bulanIndex: number; tahun: number } | null = null;
  const sampleDates: string[] = [];
  let seq = 0;

  for (const ws of wb.worksheets) {
    let mm: Map<string, string>;
    let hdr: DetectedHeader | null;
    try {
      mm = buildMergeMap(ws);
      hdr = detectHeader(ws, mm);
    } catch {
      continue;
    }
    if (!hdr) continue;
    const c = hdr.cols;
    if (c.noSp2d) hasNoSp2dCol = true;

    // Priority for determining transaction month: Tanggal Transfer > Tanggal SP2D > fallback date
    const primaryDateCol = c.tanggalTransfer || c.tanggalSp2d || hdr.fallbackDateCol || null;
    let transferOrder: 'DMY' | 'MDY' = 'DMY';
    let sp2dDateOrder: 'DMY' | 'MDY' = 'DMY';
    let spmDateOrder: 'DMY' | 'MDY' = 'DMY';
    let fallbackDateOrder: 'DMY' | 'MDY' = 'DMY';

    if (c.tanggalTransfer) transferOrder = detectDateOrder(ws, mm, hdr.row + 1, c.tanggalTransfer);
    if (c.tanggalSp2d) sp2dDateOrder = detectDateOrder(ws, mm, hdr.row + 1, c.tanggalSp2d);
    if (c.tanggalSpm) spmDateOrder = detectDateOrder(ws, mm, hdr.row + 1, c.tanggalSpm);
    if (hdr.fallbackDateCol) fallbackDateOrder = detectDateOrder(ws, mm, hdr.row + 1, hdr.fallbackDateCol);

    if (primaryDateCol) {
      hasDateCol = true;
      if (!detectedDateColName) {
        detectedDateColName = toStr(cv(ws, hdr.row, primaryDateCol, mm)) || `Kolom ${primaryDateCol}`;
      }
      detectedDateOrder = c.tanggalTransfer
        ? transferOrder
        : c.tanggalSp2d
          ? sp2dDateOrder
          : fallbackDateOrder;
    }

    const opdCol = c.kodeOpd || c.kodeUnit || null;

    for (let r = hdr.row + 1; r <= ws.rowCount; r++) {
      const kOpd = clampStr(opdCol ? toStr(cv(ws, r, opdCol, mm)) : '', LIMITS.kodeOpd);
      const nOpd = clampStr(c.namaOpd ? toStr(cv(ws, r, c.namaOpd, mm)) : '', LIMITS.namaOpd);
      const kSub = clampStr(c.kodeSubKeg ? toStr(cv(ws, r, c.kodeSubKeg, mm)) : '', LIMITS.kodeSubKeg);
      const nSub = clampStr(c.namaSubKeg ? toStr(cv(ws, r, c.namaSubKeg, mm)) : '', LIMITS.namaSubKeg);
      const kAk = clampStr(c.kodeAkun ? toStr(cv(ws, r, c.kodeAkun, mm)) : '', LIMITS.kodeAkun);
      const nAk = clampStr(c.namaAkun ? toStr(cv(ws, r, c.namaAkun, mm)) : '', LIMITS.namaAkun);

      if ((!kSub && !nSub) || (!kAk && !nAk)) continue;
      if (isSummaryText(kOpd) || isSummaryText(nOpd) || isSummaryText(kSub) || isSummaryText(kAk)) continue;
      seq++;

      const rawTransferVal = c.tanggalTransfer ? cv(ws, r, c.tanggalTransfer, mm) : null;
      const rawSp2dDateVal = c.tanggalSp2d ? cv(ws, r, c.tanggalSp2d, mm) : null;
      const rawSpmDateVal = c.tanggalSpm ? cv(ws, r, c.tanggalSpm, mm) : null;
      const rawFallbackDateVal = hdr.fallbackDateCol ? cv(ws, r, hdr.fallbackDateCol, mm) : null;

      const parsedTransfer = c.tanggalTransfer ? parseExcelDate(rawTransferVal, fallbackTahun, transferOrder) : null;
      const parsedSp2dDate = c.tanggalSp2d ? parseExcelDate(rawSp2dDateVal, fallbackTahun, sp2dDateOrder) : null;
      const parsedSpmDate = c.tanggalSpm ? parseExcelDate(rawSpmDateVal, fallbackTahun, spmDateOrder) : null;
      const parsedFallbackDate = hdr.fallbackDateCol ? parseExcelDate(rawFallbackDateVal, fallbackTahun, fallbackDateOrder) : null;

      // Month determinant: Tanggal Transfer FIRST, fallback to Tanggal SP2D, then generic date
      const parsedMonthDate = parsedTransfer || parsedSp2dDate || parsedFallbackDate;
      if (parsedMonthDate) {
        if (!firstValidDate) firstValidDate = parsedMonthDate;
        if (sampleDates.length < 3) {
          sampleDates.push(`${parsedMonthDate.iso} (${parsedMonthDate.bulan})`);
        }
      }

      drafts.push({
        seq,
        kOpd,
        nOpd,
        kSub,
        nSub,
        kAk,
        nAk,
        rawSp2d: c.noSp2d ? toStr(cv(ws, r, c.noSp2d, mm)) : '',
        rawNoSpm: clampStr(c.noSpm ? toStr(cv(ws, r, c.noSpm, mm)) : '', LIMITS.noSpm),
        tanggalSp2dIso: clampStr(parsedSp2dDate?.iso || (rawSp2dDateVal != null ? toStr(rawSp2dDateVal) : ''), LIMITS.tanggalSp2d),
        tanggalTransferIso: clampStr(parsedTransfer?.iso || (rawTransferVal != null ? toStr(rawTransferVal) : ''), LIMITS.tanggalTransfer),
        tanggalSpmIso: clampStr(parsedSpmDate?.iso || (rawSpmDateVal != null ? toStr(rawSpmDateVal) : ''), LIMITS.tanggalSpm),
        rawDateStr: parsedMonthDate?.iso || (rawTransferVal != null ? toStr(rawTransferVal) : rawSp2dDateVal != null ? toStr(rawSp2dDateVal) : ''),
        uraian: clampStr(c.uraian ? toStr(cv(ws, r, c.uraian, mm)) : '', LIMITS.uraian),
        nilaiRealisasi: c.nilai ? toNum(cv(ws, r, c.nilai, mm)) : 0,
        parsedMonthDate,
      });
    }
  }

  if (!drafts.length) {
    throw new Error('Tidak ada baris realisasi yang terbaca. Pastikan file memiliki kolom OPD, Sub Kegiatan, dan Akun/Rekening.');
  }
  if (!hasDateCol) {
    throw new Error('Kolom Tanggal Transfer / Tanggal SP2D tidak ditemukan di file Excel. Pastikan file memiliki kolom tanggal agar bulan terdeteksi otomatis.');
  }
  if (!firstValidDate) {
    throw new Error(
      `Kolom tanggal terdeteksi ("${detectedDateColName}"), namun tidak ada nilai tanggal yang valid. Periksa isi kolom tersebut.`,
    );
  }

  const rows: ParsedRealisasiRow[] = [];
  const opdMap = new Map<string, { id: string; kodeOpd: string; namaOpd: string }>();
  const monthCountMap = new Map<string, number>();
  const occurrenceMap = new Map<string, number>();
  let emptyDateRows = 0;
  let lastValidDate = firstValidDate;

  for (const d of drafts) {
    if (d.parsedMonthDate) {
      lastValidDate = d.parsedMonthDate;
    } else {
      emptyDateRows++;
    }
    const effectiveDate = d.parsedMonthDate || lastValidDate;
    const monthKey = `${effectiveDate.bulan} ${effectiveDate.tahun}`;
    monthCountMap.set(monthKey, (monthCountMap.get(monthKey) || 0) + 1);

    const effectiveOpdCode = d.kOpd || sanitizeDocId(d.nOpd || 'UMUM', LIMITS.kodeOpd);
    const roundedNilai = Math.round(Number.isFinite(d.nilaiRealisasi) ? d.nilaiRealisasi : 0);
    const tanggalSp2d = d.tanggalSp2dIso || clampStr(d.rawDateStr, LIMITS.tanggalSp2d);
    const hasSp2d = !!d.rawSp2d;

    const baseKey = hasSp2d
      ? `${effectiveDate.tahun}|${effectiveDate.bulanIndex}|${cleanCode(d.rawSp2d)}|${cleanCode(effectiveOpdCode)}|${cleanCode(d.kSub)}|${cleanCode(d.kAk)}|${roundedNilai}`
      : `${effectiveDate.tahun}|${effectiveDate.bulanIndex}|${tanggalSp2d}|${cleanCode(effectiveOpdCode)}|${cleanCode(d.kSub)}|${cleanCode(d.kAk)}|${cleanName(d.uraian)}|${roundedNilai}`;

    const occ = (occurrenceMap.get(baseKey) || 0) + 1;
    occurrenceMap.set(baseKey, occ);

    const rowHash = hashKey(`${baseKey}|#${occ}`);
    const noSp2d = clampStr(
      hasSp2d
        ? d.rawSp2d
        : `AUTO-${String(effectiveDate.bulanIndex).padStart(2, '0')}-${effectiveDate.tahun}-${rowHash.slice(0, 6).toUpperCase()}`,
      LIMITS.noSp2d,
    );

    rows.push({
      id: sanitizeDocId(`rl_${effectiveDate.tahun}${String(effectiveDate.bulanIndex).padStart(2, '0')}_${rowHash}`, LIMITS.docId),
      noSp2d,
      tanggalSp2d,
      tanggalTransfer: d.tanggalTransferIso,
      noSpm: d.rawNoSpm,
      tanggalSpm: d.tanggalSpmIso,
      bulan: effectiveDate.bulan,
      bulanIndex: effectiveDate.bulanIndex,
      tahun: effectiveDate.tahun,
      kodeOpd: effectiveOpdCode,
      namaOpd: d.nOpd || effectiveOpdCode,
      kodeSubKeg: d.kSub,
      namaSubKeg: d.nSub,
      kodeAkun: d.kAk,
      namaAkun: d.nAk,
      uraian: d.uraian,
      nilaiRealisasi: d.nilaiRealisasi,
    });

    const opdId = sanitizeDocId(`opd_${hashKey(cleanCode(effectiveOpdCode))}`, LIMITS.docId);
    if (!opdMap.has(opdId)) {
      opdMap.set(opdId, {
        id: opdId,
        kodeOpd: effectiveOpdCode,
        namaOpd: d.nOpd || effectiveOpdCode,
      });
    }
  }

  const monthSummary = Array.from(monthCountMap.entries()).map(([label, count]) => `${label} (${count})`);

  return {
    rows,
    opds: Array.from(opdMap.values()),
    hasNoSp2dCol,
    hasDateCol,
    monthSummary,
    emptyDateRows,
    detectedDateColName,
    detectedDateOrder,
    sampleDates,
  };
}

/* ================= REPORT EXPORTERS ================= */

function styleHeaderRow(row: ExcelJS.Row, colCount: number): void {
  row.height = 24;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, name: 'Calibri', size: 10 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF334155' } },
      bottom: { style: 'thin', color: { argb: 'FF334155' } },
      left: { style: 'thin', color: { argb: 'FF334155' } },
      right: { style: 'thin', color: { argb: 'FF334155' } },
    };
  }
}

export async function exportLaporanGabungan4Versi(
  rows: RealisasiItem[],
  filenamePrefix = 'Laporan_Realisasi_4_Versi',
): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Laporan Tahunan');

  const headers = [
    'No.',
    'Nomor SP2D',
    'Tanggal SP2D',
    'Bulan',
    'Tahun',
    'Kode Perangkat Daerah',
    'Nama Perangkat Daerah',
    'Kode Sub Kegiatan',
    'Nama Sub Kegiatan',
    'Kode Akun',
    'Nama Akun',
    'Uraian',
    'Nilai Realisasi',
    'Data DPA (Pembanding)',
    'Sumber Dana Perangkat Daerah',
    'Sumber Dana Perbendaharaan',
    'Sumber Dana Kas Daerah',
    'Status Rekonsiliasi',
    'Status Kunci SP2D',
    'Catatan Rekonsiliasi',
    'Kolom U',
    'Kolom V',
    'Kolom W',
    'Kolom X',
    'Kolom Y',
    'Kolom Z',
    'Kolom AA',
    'Sumber Dana', // AB = col 28
    'Bulan Gabung', // AC = col 29
  ];

  const hRow = ws.addRow(headers);
  styleHeaderRow(hRow, headers.length);

  rows.forEach((r, idx) => {
    const row = ws.addRow([
      idx + 1,
      r.noSp2d,
      r.tanggalSp2d || '-',
      r.bulan,
      r.tahun,
      r.kodeOpd,
      r.namaOpd,
      r.kodeSubKeg,
      r.namaSubKeg,
      r.kodeAkun,
      r.namaAkun,
      r.uraian,
      r.nilaiRealisasi,
      r.dpaSumberDana || 'TIDAK ADA DI DPA',
      r.sumberDanaOpd || '',
      r.sumberDanaPerbend || '',
      r.sumberDanaKasda || '',
      STATUS_LABELS[r.statusRekon],
      r.isLocked ? 'TERKUNCI' : 'TERBUKA',
      r.catatanRekon || '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      r.sumberDanaFinal || (r.statusRekon === 'PERLU_REKON' ? 'PERLU REKONSILIASI' : 'BELUM FINAL'),
      r.bulan,
    ]);
    row.getCell(13).numFmt = '#,##0';
    if (r.statusRekon === 'PERLU_REKON') {
      row.getCell(28).font = { bold: true, color: { argb: 'FFB91C1C' } };
    } else if (r.statusRekon === 'FINAL_OTOMATIS' || r.statusRekon === 'FINAL_REKON') {
      row.getCell(28).font = { bold: true, color: { argb: 'FF15803D' } };
    }
  });

  const widths = [6, 24, 14, 12, 8, 20, 30, 20, 32, 18, 30, 30, 18, 26, 26, 26, 26, 18, 16, 26, 8, 8, 8, 8, 8, 8, 8, 28, 14];
  widths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });
  // Hide unused spacer columns U..AA cleanly
  for (let col = 21; col <= 27; col++) {
    ws.getColumn(col).hidden = true;
  }

  const buf = await wb.xlsx.writeBuffer();
  const d = new Date();
  const dateStr = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  triggerDownload(buf, `${filenamePrefix}_${dateStr}.xlsx`);
}

export async function exportPerbandinganVersi(rows: RealisasiItem[], title = 'Perbandingan_4_Versi'): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Perbandingan Versi');
  const headers = [
    'No.',
    'Nomor SP2D',
    'Tanggal SP2D',
    'Tanggal Transfer',
    'Nomor SPM',
    'Tanggal SPM',
    'Bulan',
    'Kode Perangkat Daerah',
    'Nama Perangkat Daerah',
    'Sub Kegiatan',
    'Akun / Rekening',
    'Keterangan Dokumen',
    'Nilai Realisasi',
    'Data DPA Pembanding',
    'Versi Perangkat Daerah',
    'Versi Perbendaharaan',
    'Versi Kas Daerah',
    'Keputusan Final',
    'Status Rekonsiliasi',
    'Kesesuaian dengan DPA',
  ];
  styleHeaderRow(ws.addRow(headers), headers.length);

  rows.forEach((r, idx) => {
    const selisihDpa =
      r.sumberDanaFinal && r.dpaSources.length > 0 && !r.dpaSources.includes(r.sumberDanaFinal)
        ? 'BERBEDA'
        : r.dpaSources.length === 0
          ? 'TIDAK ADA DI DPA'
          : 'SESUAI';
    const row = ws.addRow([
      idx + 1,
      r.noSp2d,
      r.tanggalSp2d || '-',
      r.tanggalTransfer || '-',
      r.noSpm || '-',
      r.tanggalSpm || '-',
      r.bulan,
      r.kodeOpd,
      r.namaOpd,
      `${r.kodeSubKeg} ${r.namaSubKeg}`.trim(),
      `${r.kodeAkun} ${r.namaAkun}`.trim(),
      r.uraian || '-',
      r.nilaiRealisasi,
      r.dpaSumberDana || '-',
      r.sumberDanaOpd || '-',
      r.sumberDanaPerbend || '-',
      r.sumberDanaKasda || '-',
      r.sumberDanaFinal || '-',
      STATUS_LABELS[r.statusRekon],
      selisihDpa,
    ]);
    row.getCell(13).numFmt = '#,##0';
  });

  [6, 24, 14, 14, 24, 14, 12, 20, 30, 34, 32, 34, 18, 24, 26, 26, 26, 26, 18, 20].forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });

  const buf = await wb.xlsx.writeBuffer();
  triggerDownload(buf, `${title}.xlsx`);
}

export async function exportRekapSumberDana(rows: RealisasiItem[]): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Rekapitulasi Sumber Dana');
  const map = new Map<string, { count: number; total: number; finalCount: number; rekonCount: number }>();

  for (const r of rows) {
    const key = r.sumberDanaFinal || '(Belum Final)';
    const cur = map.get(key) || { count: 0, total: 0, finalCount: 0, rekonCount: 0 };
    cur.count++;
    cur.total += r.nilaiRealisasi;
    if (r.statusRekon === 'FINAL_OTOMATIS' || r.statusRekon === 'FINAL_REKON') cur.finalCount++;
    if (r.statusRekon === 'PERLU_REKON') cur.rekonCount++;
    map.set(key, cur);
  }

  const headers = ['No.', 'Sumber Dana Final', 'Jumlah Baris', 'Total Nilai Realisasi', 'Sudah Final', 'Perlu Rekonsiliasi'];
  styleHeaderRow(ws.addRow(headers), headers.length);

  Array.from(map.entries())
    .sort((a, b) => b[1].total - a[1].total)
    .forEach(([sd, s], idx) => {
      const row = ws.addRow([idx + 1, sd, s.count, s.total, s.finalCount, s.rekonCount]);
      row.getCell(4).numFmt = '#,##0';
    });

  [6, 36, 14, 22, 14, 18].forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });

  const buf = await wb.xlsx.writeBuffer();
  triggerDownload(buf, 'Rekapitulasi_Sumber_Dana_Final.xlsx');
}

export interface SumberDanaMultiVersiRow {
  sumberDana: string;
  paguDpa: number;
  dpaRows: number;
  opdCount: number;
  opdNilai: number;
  perbendCount: number;
  perbendNilai: number;
  kasdaCount: number;
  kasdaNilai: number;
  finalCount: number;
  finalNilai: number;
  sisaPagu: number;
  persenSerapan: number | null;
  melebihiPagu: boolean;
}

export function buildSumberDanaMultiVersiSummary(
  realisasiRows: RealisasiItem[],
  dpaItems: DpaItem[],
): SumberDanaMultiVersiRow[] {
  const UNASSIGNED = '(Belum Diisi)';
  const map = new Map<string, SumberDanaMultiVersiRow>();
  const ensure = (sd: string): SumberDanaMultiVersiRow => {
    const key = sd || UNASSIGNED;
    let cur = map.get(key);
    if (!cur) {
      cur = {
        sumberDana: key,
        paguDpa: 0,
        dpaRows: 0,
        opdCount: 0,
        opdNilai: 0,
        perbendCount: 0,
        perbendNilai: 0,
        kasdaCount: 0,
        kasdaNilai: 0,
        finalCount: 0,
        finalNilai: 0,
        sisaPagu: 0,
        persenSerapan: null,
        melebihiPagu: false,
      };
      map.set(key, cur);
    }
    return cur;
  };

  for (const d of dpaItems) {
    if (!d.sumberDana) continue;
    const cur = ensure(d.sumberDana);
    cur.paguDpa += Number(d.pagu) || 0;
    cur.dpaRows++;
  }

  for (const r of realisasiRows) {
    const val = Number(r.nilaiRealisasi) || 0;
    const opdBucket = ensure(r.sumberDanaOpd || UNASSIGNED);
    opdBucket.opdCount++;
    opdBucket.opdNilai += val;

    const prbBucket = ensure(r.sumberDanaPerbend || UNASSIGNED);
    prbBucket.perbendCount++;
    prbBucket.perbendNilai += val;

    const ksdBucket = ensure(r.sumberDanaKasda || UNASSIGNED);
    ksdBucket.kasdaCount++;
    ksdBucket.kasdaNilai += val;

    const finBucket = ensure(r.sumberDanaFinal || UNASSIGNED);
    finBucket.finalCount++;
    finBucket.finalNilai += val;
  }

  const rows = Array.from(map.values()).map((row) => {
    const sisaPagu = row.paguDpa - row.finalNilai;
    const persenSerapan = row.paguDpa > 0 ? (row.finalNilai / row.paguDpa) * 100 : null;
    const melebihiPagu = row.paguDpa > 0 && row.finalNilai > row.paguDpa;
    return {
      ...row,
      sisaPagu,
      persenSerapan,
      melebihiPagu,
    };
  });

  return rows.sort((a, b) => {
    if (a.sumberDana === UNASSIGNED) return 1;
    if (b.sumberDana === UNASSIGNED) return -1;
    const aMax = Math.max(a.finalNilai, a.opdNilai, a.perbendNilai, a.kasdaNilai, a.paguDpa);
    const bMax = Math.max(b.finalNilai, b.opdNilai, b.perbendNilai, b.kasdaNilai, b.paguDpa);
    return bMax - aMax || a.sumberDana.localeCompare(b.sumberDana);
  });
}

export async function exportRekapSumberDanaSemuaVersi(
  realisasiRows: RealisasiItem[],
  dpaItems: DpaItem[],
  filenamePrefix = 'Rekapitulasi_Sumber_Dana_Semua_Versi',
): Promise<void> {
  const summary = buildSumberDanaMultiVersiSummary(realisasiRows, dpaItems);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sumber Dana Semua Versi');
  ws.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  const headers = [
    'No.',
    'Sumber Dana',
    'Pagu DPA (Rp)',
    'Baris Perangkat Daerah',
    'Realisasi Versi Perangkat Daerah (Rp)',
    'Baris Perbendaharaan',
    'Realisasi Versi Perbendaharaan (Rp)',
    'Baris Kas Daerah',
    'Realisasi Versi Kas Daerah (Rp)',
    'Baris Final',
    'Realisasi Keputusan Final (Rp)',
    'Sisa Pagu (Rp)',
    'Serapan (%)',
  ];
  styleHeaderRow(ws.addRow(headers), headers.length);

  let totDpa = 0;
  let totOpdCount = 0;
  let totOpd = 0;
  let totPrbCount = 0;
  let totPrb = 0;
  let totKsdCount = 0;
  let totKsd = 0;
  let totFinCount = 0;
  let totFin = 0;

  summary.forEach((s, idx) => {
    totDpa += s.paguDpa;
    totOpdCount += s.opdCount;
    totOpd += s.opdNilai;
    totPrbCount += s.perbendCount;
    totPrb += s.perbendNilai;
    totKsdCount += s.kasdaCount;
    totKsd += s.kasdaNilai;
    totFinCount += s.finalCount;
    totFin += s.finalNilai;

    const serapanRatio = s.paguDpa > 0 ? s.finalNilai / s.paguDpa : null;
    const row = ws.addRow([
      idx + 1,
      s.sumberDana,
      s.paguDpa,
      s.opdCount,
      s.opdNilai,
      s.perbendCount,
      s.perbendNilai,
      s.kasdaCount,
      s.kasdaNilai,
      s.finalCount,
      s.finalNilai,
      s.paguDpa > 0 ? s.sisaPagu : 0,
      serapanRatio != null ? serapanRatio : 0,
    ]);
    [3, 5, 7, 9, 11, 12].forEach((c) => {
      row.getCell(c).numFmt = '#,##0';
    });
    [4, 6, 8, 10].forEach((c) => {
      row.getCell(c).numFmt = '#,##0';
    });
    row.getCell(13).numFmt = '0.0%';
    if (s.melebihiPagu) {
      row.getCell(12).font = { bold: true, color: { argb: 'FFB91C1C' } };
      row.getCell(13).font = { bold: true, color: { argb: 'FFB91C1C' } };
    }
  });

  const totSisa = totDpa - totFin;
  const totSerapan = totDpa > 0 ? totFin / totDpa : 0;
  const totalRow = ws.addRow([
    '',
    'JUMLAH TOTAL',
    totDpa,
    totOpdCount,
    totOpd,
    totPrbCount,
    totPrb,
    totKsdCount,
    totKsd,
    totFinCount,
    totFin,
    totSisa,
    totSerapan,
  ]);
  for (let c = 1; c <= headers.length; c++) {
    const cell = totalRow.getCell(c);
    cell.font = { bold: true, name: 'Calibri', size: 10 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
  }
  [3, 4, 5, 6, 7, 8, 9, 10, 11, 12].forEach((c) => {
    totalRow.getCell(c).numFmt = '#,##0';
  });
  totalRow.getCell(13).numFmt = '0.0%';

  [6, 38, 22, 12, 22, 12, 24, 12, 22, 12, 24, 22, 14].forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });

  const buf = await wb.xlsx.writeBuffer();
  triggerDownload(buf, `${filenamePrefix}.xlsx`);
}

export async function exportRekapPerOpd(rows: RealisasiItem[]): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Rekapitulasi Perangkat Daerah');
  const map = new Map<
    string,
    { namaOpd: string; total: number; baris: number; opd: number; perbend: number; kasda: number; perluRekon: number; final: number }
  >();

  for (const r of rows) {
    const cur = map.get(r.kodeOpd) || {
      namaOpd: r.namaOpd,
      total: 0,
      baris: 0,
      opd: 0,
      perbend: 0,
      kasda: 0,
      perluRekon: 0,
      final: 0,
    };
    cur.baris++;
    cur.total += r.nilaiRealisasi;
    if (r.sumberDanaOpd) cur.opd++;
    if (r.sumberDanaPerbend) cur.perbend++;
    if (r.sumberDanaKasda) cur.kasda++;
    if (r.statusRekon === 'PERLU_REKON') cur.perluRekon++;
    if (r.statusRekon === 'FINAL_OTOMATIS' || r.statusRekon === 'FINAL_REKON') cur.final++;
    map.set(r.kodeOpd, cur);
  }

  const headers = [
    'No.',
    'Kode Perangkat Daerah',
    'Nama Perangkat Daerah',
    'Jumlah Baris',
    'Total Realisasi',
    'Terisi Perangkat Daerah',
    'Terisi Perbendaharaan',
    'Terisi Kas Daerah',
    'Perlu Rekonsiliasi',
    'Sudah Final',
    'Persentase Final',
  ];
  styleHeaderRow(ws.addRow(headers), headers.length);

  Array.from(map.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .forEach(([kode, s], idx) => {
      const pct = s.baris ? s.final / s.baris : 0;
      const row = ws.addRow([
        idx + 1,
        kode,
        s.namaOpd,
        s.baris,
        s.total,
        s.opd,
        s.perbend,
        s.kasda,
        s.perluRekon,
        s.final,
        pct,
      ]);
      row.getCell(5).numFmt = '#,##0';
      row.getCell(11).numFmt = '0.0%';
    });

  [6, 22, 34, 14, 20, 20, 20, 18, 18, 14, 16].forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });

  const buf = await wb.xlsx.writeBuffer();
  triggerDownload(buf, 'Rekapitulasi_Realisasi_Per_Perangkat_Daerah.xlsx');
}

export async function exportBaRekonExcel(ba: BaRekon, items: BaRekonItem[]): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Berita Acara Rekonsiliasi');
  ws.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };

  const headers = [
    'No.',
    'Nomor SP2D',
    'Tanggal SP2D',
    'Tanggal Transfer',
    'Nomor SPM',
    'Tanggal SPM',
    'Bulan',
    'Perangkat Daerah (SKPD / OPD)',
    'Sub Kegiatan',
    'Akun / Rekening',
    'Keterangan Dokumen',
    'Nilai Realisasi',
    'Data DPA Pembanding',
    'Versi Perangkat Daerah',
    'Versi Perbendaharaan',
    'Versi Kas Daerah',
    'Keputusan Final',
    'Status Rekonsiliasi',
    'Alasan / Dasar Rekonsiliasi',
  ];

  const colCount = headers.length;
  const rTitle = ws.addRow(['BERITA ACARA REKONSILIASI SUMBER DANA REALISASI APBD']);
  rTitle.font = { bold: true, size: 14, name: 'Calibri' };
  ws.mergeCells(1, 1, 1, colCount);
  rTitle.alignment = { horizontal: 'center', vertical: 'middle' };
  rTitle.height = 24;

  const rSub = ws.addRow([`Nomor: ${ba.nomorBa}`]);
  rSub.font = { bold: true, size: 11, name: 'Calibri' };
  ws.mergeCells(2, 1, 2, colCount);
  rSub.alignment = { horizontal: 'center', vertical: 'middle' };

  const rMeta1 = ws.addRow([`Tanggal Berita Acara: ${ba.tanggalBa}   |   Bulan: ${ba.bulan}   |   Tahun: ${ba.tahun}`]);
  ws.mergeCells(3, 1, 3, colCount);
  rMeta1.alignment = { horizontal: 'center' };

  const rMeta2 = ws.addRow([`Perangkat Daerah: ${ba.kodeOpd ? `${ba.kodeOpd} - ${ba.namaOpd}` : 'Semua Perangkat Daerah / Lintas SKPD'}`]);
  ws.mergeCells(4, 1, 4, colCount);
  rMeta2.alignment = { horizontal: 'center' };

  const rMeta3 = ws.addRow([
    `Total Baris: ${ba.jumlahBaris}   |   Sama Otomatis: ${ba.jumlahSamaOtomatis}   |   Selisih Rekonsiliasi: ${ba.jumlahSelisih}`,
  ]);
  ws.mergeCells(5, 1, 5, colCount);
  rMeta3.alignment = { horizontal: 'center' };

  const rNote = ws.addRow([`Catatan: ${ba.catatan || '-'}`]);
  ws.mergeCells(6, 1, 6, colCount);
  ws.addRow([]);

  styleHeaderRow(ws.addRow(headers), colCount);

  let totalNilai = 0;
  items.forEach((it, idx) => {
    const val = Number(it.nilaiRealisasi) || 0;
    totalNilai += val;
    const row = ws.addRow([
      idx + 1,
      it.noSp2d,
      it.tanggalSp2d || '-',
      it.tanggalTransfer || '-',
      it.noSpm || '-',
      it.tanggalSpm || '-',
      it.bulan,
      it.namaOpd || it.kodeOpd,
      `${it.kodeSubKeg} ${it.namaSubKeg}`.trim(),
      `${it.kodeAkun} ${it.namaAkun}`.trim(),
      it.uraian || '-',
      val,
      it.dpaSumberDana || '-',
      it.sumberDanaOpd || '-',
      it.sumberDanaPerbend || '-',
      it.sumberDanaKasda || '-',
      it.sumberDanaFinal || '-',
      STATUS_LABELS[it.statusRekon as keyof typeof STATUS_LABELS] || it.statusRekon,
      it.alasanRekon || '-',
    ]);
    row.getCell(12).numFmt = '#,##0';
    for (let c = 1; c <= colCount; c++) {
      const cell = row.getCell(c);
      cell.font = { name: 'Calibri', size: 10, bold: c === 17 };
      cell.alignment = { vertical: 'top', horizontal: c === 1 ? 'center' : c === 12 ? 'right' : 'left', wrapText: true };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    }
  });

  // Total row
  const totalRow = ws.addRow([
    'JUMLAH TOTAL REALISASI',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    totalNilai || Number(ba.totalNilai) || 0,
    `${items.length} transaksi telah direkonsiliasi final`,
    '',
    '',
    '',
    '',
    '',
    '',
  ]);
  ws.mergeCells(totalRow.number, 1, totalRow.number, 11);
  ws.mergeCells(totalRow.number, 13, totalRow.number, colCount);
  totalRow.height = 22;
  for (let c = 1; c <= colCount; c++) {
    const cell = totalRow.getCell(c);
    cell.font = { bold: true, name: 'Calibri', size: 10 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    cell.alignment = {
      vertical: 'middle',
      horizontal: c <= 11 ? 'right' : c === 12 ? 'right' : 'left',
    };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF475569' } },
      bottom: { style: 'medium', color: { argb: 'FF475569' } },
      left: { style: 'thin', color: { argb: 'FF475569' } },
      right: { style: 'thin', color: { argb: 'FF475569' } },
    };
  }
  totalRow.getCell(12).numFmt = '#,##0';

  ws.addRow([]);
  ws.addRow([]);

  // Structured 3-Role Signature Block (Perangkat Daerah, Perbendaharaan, Kas Daerah)
  const signers = [
    {
      jabatan: ba.signers?.opd?.jabatan || 'Pejabat Perwakilan Perangkat Daerah',
      unitKerja: ba.signers?.opd?.unitKerja || ba.namaOpd || ba.kodeOpd || 'Perangkat Daerah',
      nama: ba.signers?.opd?.nama || ba.penandatanganOpd || '________________________',
      pangkat: ba.signers?.opd?.pangkatGolongan || '',
      nip: `NIP. ${ba.signers?.opd?.nip || '________________________'}`,
      startCol: 2,
      endCol: 6,
    },
    {
      jabatan: ba.signers?.perbend?.jabatan || 'Pejabat Perbendaharaan',
      unitKerja: ba.signers?.perbend?.unitKerja || 'Bidang Perbendaharaan',
      nama: ba.signers?.perbend?.nama || ba.penandatanganPerbend || '________________________',
      pangkat: ba.signers?.perbend?.pangkatGolongan || '',
      nip: `NIP. ${ba.signers?.perbend?.nip || '________________________'}`,
      startCol: 8,
      endCol: 12,
    },
    {
      jabatan: ba.signers?.kasda?.jabatan || 'Pejabat Kas Daerah',
      unitKerja: ba.signers?.kasda?.unitKerja || 'Bidang Kas Daerah',
      nama: ba.signers?.kasda?.nama || ba.penandatanganKasda || '________________________',
      pangkat: ba.signers?.kasda?.pangkatGolongan || '',
      nip: `NIP. ${ba.signers?.kasda?.nip || '________________________'}`,
      startCol: 14,
      endCol: 18,
    },
  ];

  const hasAnyPangkat = signers.some((s) => !!s.pangkat);
  const rJabatan = ws.addRow([]);
  const rUnit = ws.addRow([]);
  const rGap1 = ws.addRow([]);
  const rGap2 = ws.addRow([]);
  const rGap3 = ws.addRow([]);
  rGap1.height = 18;
  rGap2.height = 18;
  rGap3.height = 18;
  const rNama = ws.addRow([]);
  const rPangkat = hasAnyPangkat ? ws.addRow([]) : null;
  const rNip = ws.addRow([]);

  for (const s of signers) {
    ws.mergeCells(rJabatan.number, s.startCol, rJabatan.number, s.endCol);
    const cJab = rJabatan.getCell(s.startCol);
    cJab.value = s.jabatan;
    cJab.font = { bold: true, name: 'Calibri', size: 10 };
    cJab.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };

    ws.mergeCells(rUnit.number, s.startCol, rUnit.number, s.endCol);
    const cUnit = rUnit.getCell(s.startCol);
    cUnit.value = s.unitKerja;
    cUnit.font = { name: 'Calibri', size: 10 };
    cUnit.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };

    ws.mergeCells(rNama.number, s.startCol, rNama.number, s.endCol);
    const cNama = rNama.getCell(s.startCol);
    cNama.value = s.nama;
    cNama.font = { bold: true, underline: true, name: 'Calibri', size: 10 };
    cNama.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };

    if (rPangkat) {
      ws.mergeCells(rPangkat.number, s.startCol, rPangkat.number, s.endCol);
      const cPangkat = rPangkat.getCell(s.startCol);
      cPangkat.value = s.pangkat || '';
      cPangkat.font = { name: 'Calibri', size: 9 };
      cPangkat.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    }

    ws.mergeCells(rNip.number, s.startCol, rNip.number, s.endCol);
    const cNip = rNip.getCell(s.startCol);
    cNip.value = s.nip;
    cNip.font = { name: 'Calibri', size: 9 };
    cNip.alignment = { horizontal: 'center', vertical: 'middle' };
  }

  rJabatan.height = 24;
  rUnit.height = 24;

  [6, 24, 14, 14, 24, 14, 11, 28, 34, 30, 32, 18, 22, 24, 24, 24, 24, 18, 28].forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });

  const buf = await wb.xlsx.writeBuffer();
  triggerDownload(buf, `${sanitizeDocId(ba.nomorBa, 60)}.xlsx`);
}

export async function exportAuditTrail(logs: RiwayatLog[]): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Riwayat Jejak Audit');
  const headers = [
    'No.',
    'Waktu',
    'Nomor SP2D',
    'Kode Perangkat Daerah',
    'Aktivitas',
    'Tingkat Pengisian',
    'Nilai Lama',
    'Nilai Baru',
    'Petugas Pelaksana',
    'Peran',
    'Catatan',
  ];
  styleHeaderRow(ws.addRow(headers), headers.length);

  logs.forEach((l, idx) => {
    const waktu = formatDateTimeIndo(l.createdAt);
    ws.addRow([
      idx + 1,
      waktu,
      l.noSp2d || '-',
      l.kodeOpd || '-',
      AKSI_LABELS[l.aksi] || l.aksi,
      l.levelPengisian,
      l.nilaiLama || '-',
      l.nilaiBaru || '-',
      l.actorName,
      ROLE_LABELS[l.actorRole as UserRole] || (l.actorRole === 'sistem' ? 'Sistem Otomatis' : l.actorRole),
      l.catatan || '-',
    ]);
  });

  [6, 22, 24, 20, 24, 18, 24, 24, 24, 20, 36].forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });

  const buf = await wb.xlsx.writeBuffer();
  triggerDownload(buf, 'Riwayat_Jejak_Audit_Rekonsiliasi_APBD.xlsx');
}

/* ================= REGISTER SP2D PENCAIRAN (SIPD) PARSER ================= */
export interface ParsedRegisterSp2dRow {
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
}

export interface ParsedRegisterSp2dResult {
  rows: ParsedRegisterSp2dRow[];
  totalBruto: number;
  sheetName: string;
  skippedDuplicateCount: number;
  jenisSummary: Array<{ jenis: string; count: number; bruto: number }>;
  tahunSummary: number[];
}

function extractKodeOpdFromSp2d(noSp2d: string): string {
  const m = /\/(\d+\.\d+\.\d+\.\d+\.\d+\.\d+\.\d+\.\d+)\//.exec(noSp2d);
  return m ? m[1].trim() : '';
}

function extractJenisFromSp2d(noSp2d: string, rawJenis: string): string {
  const cleaned = rawJenis.toUpperCase().replace(/[^A-Z]/g, '').trim();
  if (cleaned === 'LS' || cleaned === 'GU' || cleaned === 'UP' || cleaned === 'TU' || cleaned === 'NIHIL') {
    return cleaned;
  }
  const upper = noSp2d.toUpperCase();
  if (upper.includes('/GU/')) return 'GU';
  if (upper.includes('/LS/')) return 'LS';
  if (upper.includes('/UP/')) return 'UP';
  if (upper.includes('/TU/')) return 'TU';
  return cleaned || 'LAINNYA';
}

function extractYearFromSp2d(noSp2d: string, fallbackYear: number): number {
  const m = /\/(\d{4})\s*$/.exec(noSp2d.trim());
  if (m) {
    const y = Number(m[1]);
    if (y >= 2000 && y <= 2100) return y;
  }
  return fallbackYear;
}

export async function parseRegisterSp2dExcel(
  file: File,
  fallbackTahun: number,
): Promise<ParsedRegisterSp2dResult> {
  const buf = await file.arrayBuffer();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  if (!wb.worksheets.length) {
    throw new Error('Berkas Excel tidak memiliki lembar kerja (sheet).');
  }

  let bestWs: ExcelJS.Worksheet | null = null;
  let bestMm = new Map<string, string>();
  let headerRow = -1;
  let cols = {
    noSp2d: 0,
    tanggalPembuatan: 0,
    tanggalPencairan: 0,
    unitSkpd: 0,
    namaPenerima: 0,
    keterangan: 0,
    jenisSp2d: 0,
    bruto: 0,
  };

  for (const ws of wb.worksheets) {
    const mm = buildMergeMap(ws);
    const maxScan = Math.min(ws.rowCount, 35);
    for (let r = 1; r <= maxScan; r++) {
      const found = {
        noSp2d: 0,
        tanggalPembuatan: 0,
        tanggalPencairan: 0,
        unitSkpd: 0,
        namaPenerima: 0,
        keterangan: 0,
        jenisSp2d: 0,
        bruto: 0,
      };
      const maxCol = Math.min(ws.columnCount || 20, 40);
      for (let c = 1; c <= maxCol; c++) {
        const h = norm(cv(ws, r, c, mm));
        if (!h) continue;
        if (!found.noSp2d && (h.includes('nomorsp2d') || h.includes('nosp2d') || (h.includes('sp2d') && h.includes('no') && !h.includes('tgl') && !h.includes('tanggal')))) {
          found.noSp2d = c;
        } else if (!found.tanggalPembuatan && h.includes('sp2d') && (h.includes('pembuatan') || h.includes('buat'))) {
          found.tanggalPembuatan = c;
        } else if (!found.tanggalPencairan && h.includes('sp2d') && (h.includes('pencairan') || h.includes('cair'))) {
          found.tanggalPencairan = c;
        } else if (!found.unitSkpd && (h.includes('unitskpd') || h.includes('skpd') || h.includes('opd'))) {
          found.unitSkpd = c;
        } else if (!found.namaPenerima && h.includes('penerima')) {
          found.namaPenerima = c;
        } else if (!found.keterangan && (h.includes('keterangan') || h.includes('uraian') || h.includes('keperluan'))) {
          found.keterangan = c;
        } else if (!found.jenisSp2d && (h.includes('jenissp2d') || h === 'jenis')) {
          found.jenisSp2d = c;
        } else if (!found.bruto && (h === 'bruto' || h.includes('nilaibruto') || h.includes('jumlahbruto') || h.includes('brutosp2d'))) {
          found.bruto = c;
        }
      }
      if (found.noSp2d && found.bruto) {
        bestWs = ws;
        bestMm = mm;
        headerRow = r;
        cols = found;
        break;
      }
    }
    if (bestWs) break;
  }

  if (!bestWs || headerRow < 1) {
    throw new Error(
      'Header Register SP2D tidak dikenali. Pastikan berkas memiliki kolom "Nomor SP2D" dan "Bruto".',
    );
  }

  const startRow = headerRow + 1;
  const dateOrder = cols.tanggalPencairan
    ? detectDateOrder(bestWs, bestMm, startRow, cols.tanggalPencairan)
    : 'DMY';
  const createDateOrder = cols.tanggalPembuatan
    ? detectDateOrder(bestWs, bestMm, startRow, cols.tanggalPembuatan)
    : 'DMY';

  const seenSp2d = new Set<string>();
  const rows: ParsedRegisterSp2dRow[] = [];
  let skippedDuplicateCount = 0;

  for (let r = startRow; r <= bestWs.rowCount; r++) {
    const rawNoSp2d = toStr(cv(bestWs, r, cols.noSp2d, bestMm)).replace(/\s+/g, ' ').trim();
    if (!rawNoSp2d) continue;
    if (isSummaryText(rawNoSp2d)) continue;
    if (norm(rawNoSp2d).includes('nomorsp2d') || norm(rawNoSp2d) === 'nosp2d') continue;

    const dedupeKey = rawNoSp2d.toUpperCase();
    if (seenSp2d.has(dedupeKey)) {
      skippedDuplicateCount++;
      continue;
    }
    seenSp2d.add(dedupeKey);

    const parsedCair = cols.tanggalPencairan
      ? parseExcelDate(cv(bestWs, r, cols.tanggalPencairan, bestMm), fallbackTahun, dateOrder)
      : null;
    const parsedBuat = cols.tanggalPembuatan
      ? parseExcelDate(cv(bestWs, r, cols.tanggalPembuatan, bestMm), fallbackTahun, createDateOrder)
      : null;
    const activeDate = parsedCair || parsedBuat;

    const unitSkpd = clampStr(
      cols.unitSkpd ? toStr(cv(bestWs, r, cols.unitSkpd, bestMm)) : '',
      LIMITS.namaOpd,
    );
    const namaPenerima = clampStr(
      cols.namaPenerima ? toStr(cv(bestWs, r, cols.namaPenerima, bestMm)) : '',
      LIMITS.penandatangan,
    );
    const keterangan = clampStr(
      cols.keterangan ? toStr(cv(bestWs, r, cols.keterangan, bestMm)) : '',
      LIMITS.uraian,
    );
    const rawJenis = cols.jenisSp2d ? toStr(cv(bestWs, r, cols.jenisSp2d, bestMm)) : '';
    const bruto = toNum(cv(bestWs, r, cols.bruto, bestMm));
    const tahun = activeDate?.tahun ?? extractYearFromSp2d(rawNoSp2d, fallbackTahun);

    rows.push({
      noSp2d: clampStr(rawNoSp2d, LIMITS.noSp2d),
      tanggalPembuatan: clampStr(
        parsedBuat?.iso || (cols.tanggalPembuatan ? toStr(cv(bestWs, r, cols.tanggalPembuatan, bestMm)) : ''),
        LIMITS.tanggalSp2d,
      ),
      tanggalPencairan: clampStr(
        parsedCair?.iso || (cols.tanggalPencairan ? toStr(cv(bestWs, r, cols.tanggalPencairan, bestMm)) : ''),
        LIMITS.tanggalTransfer,
      ),
      bulan: activeDate?.bulan || '',
      bulanIndex: activeDate?.bulanIndex || 0,
      tahun,
      kodeOpd: clampStr(extractKodeOpdFromSp2d(rawNoSp2d), LIMITS.kodeOpd),
      unitSkpd,
      namaPenerima,
      keterangan,
      jenisSp2d: extractJenisFromSp2d(rawNoSp2d, rawJenis),
      bruto: Number.isFinite(bruto) ? bruto : 0,
    });
  }

  if (!rows.length) {
    throw new Error('Tidak ada baris SP2D yang terbaca dari berkas Register SP2D.');
  }

  const jenisMap = new Map<string, { count: number; bruto: number }>();
  const tahunSet = new Set<number>();
  let totalBruto = 0;

  for (const row of rows) {
    totalBruto += row.bruto;
    tahunSet.add(row.tahun);
    const cur = jenisMap.get(row.jenisSp2d) || { count: 0, bruto: 0 };
    cur.count += 1;
    cur.bruto += row.bruto;
    jenisMap.set(row.jenisSp2d, cur);
  }

  return {
    rows,
    totalBruto,
    sheetName: bestWs.name,
    skippedDuplicateCount,
    jenisSummary: Array.from(jenisMap.entries())
      .map(([jenis, v]) => ({ jenis, count: v.count, bruto: v.bruto }))
      .sort((a, b) => b.count - a.count),
    tahunSummary: Array.from(tahunSet).sort((a, b) => b - a),
  };
}
