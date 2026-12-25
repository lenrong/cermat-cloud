import type { RekonStatus, RealisasiItem } from '../types';

const utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

export function clampStr(val: unknown, maxLen: number): string {
  const s = String(val == null ? '' : val).trim();
  if (maxLen <= 0 || !s) return '';
  let out = s.length > maxLen ? s.slice(0, maxLen) : s;
  if (utf8Encoder && utf8Encoder.encode(out).length > maxLen) {
    let bytes = 0;
    let end = 0;
    for (const ch of out) {
      const chBytes = utf8Encoder.encode(ch).length;
      if (bytes + chBytes > maxLen) break;
      bytes += chBytes;
      end += ch.length;
    }
    out = out.slice(0, end);
  }
  return out.trim();
}

export function sanitizeDocId(raw: string, maxLen = 120): string {
  const cleaned = raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) {
    return 'doc_' + Math.random().toString(36).slice(2, 10);
  }
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
}

export function hashKey(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export function computeRekonOutcome(
  opd: string,
  perbend: string,
  kasda: string,
): { statusRekon: RekonStatus; sumberDanaFinal: string } {
  const a = opd.trim();
  const b = perbend.trim();
  const c = kasda.trim();

  if (!a || !b || !c) {
    return { statusRekon: 'MENUNGGU', sumberDanaFinal: '' };
  }
  if (a === b && b === c) {
    return { statusRekon: 'FINAL_OTOMATIS', sumberDanaFinal: a };
  }
  return { statusRekon: 'PERLU_REKON', sumberDanaFinal: '' };
}

export function isDiscrepancyWithDpa(row: RealisasiItem): boolean {
  if (!row.dpaSources.length) return false;
  if (!row.sumberDanaFinal) return false;
  return !row.dpaSources.includes(row.sumberDanaFinal);
}

export function formatRupiah(value: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Number.isFinite(value) ? value : 0);
}

export function formatCompactRupiah(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000_000) return `Rp ${(value / 1_000_000_000_000).toFixed(2)} T`;
  if (abs >= 1_000_000_000) return `Rp ${(value / 1_000_000_000).toFixed(2)} M`;
  if (abs >= 1_000_000) return `Rp ${(value / 1_000_000).toFixed(1)} Jt`;
  return formatRupiah(value);
}

export function formatDateIndo(dateStr?: string): string {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

export function formatDateTimeIndo(dateStr?: string | null): string {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleString('id-ID');
}

export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function buildNomorBa(tahun: number, seq: number, kodeOpd?: string): string {
  const pad = String(seq).padStart(3, '0');
  if (kodeOpd) {
    const cleanOpd = kodeOpd.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 50);
    return `BA-REKON/${cleanOpd}/${tahun}/${pad}`;
  }
  return `BA-REKON/APBD/${tahun}/${pad}`;
}
