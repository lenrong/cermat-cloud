import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { and, eq, gt } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { localAccounts, localSessions, opdList, users } from '../db/schema.ts';
import { LOCAL_TOKEN_PREFIX, hashSessionToken } from '../lib/localAuth.ts';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'hendra.keumamuju@gmail.com';

export type AuthRole = 'pending' | 'admin' | 'opd' | 'perbend' | 'kasda';

export interface DbUserProfile {
  id?: number;
  uid: string;
  email: string;
  displayName: string;
  role: AuthRole;
  kodeOpd: string;
  namaOpd: string;
  nip?: string;
  jabatan?: string;
  pangkatGolongan?: string;
  noHp?: string;
  isLocalAccount?: boolean;
  isSimulating?: boolean;
  realRole?: AuthRole;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  profile?: DbUserProfile;
  realProfile?: DbUserProfile;
  localTokenHash?: string;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sesi login tidak ditemukan. Silakan masuk kembali.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Token login kosong.' });
    return;
  }

  // Branch 1: Temporary local account session token (non-Google login)
  if (token.startsWith(LOCAL_TOKEN_PREFIX)) {
    try {
      const tokenHash = hashSessionToken(token);
      const rows = await db
        .select({
          account: localAccounts,
          expiresAt: localSessions.expiresAt,
        })
        .from(localSessions)
        .innerJoin(localAccounts, eq(localSessions.accountId, localAccounts.id))
        .where(
          and(
            eq(localSessions.tokenHash, tokenHash),
            eq(localAccounts.isActive, true),
            gt(localSessions.expiresAt, new Date()),
          ),
        )
        .limit(1);

      if (!rows.length) {
        res.status(401).json({ error: 'Sesi akun sementara tidak valid atau sudah berakhir.' });
        return;
      }

      const acc = rows[0].account;
      const role: AuthRole =
        acc.role === 'perbend' || acc.role === 'kasda' || acc.role === 'opd'
          ? acc.role
          : 'pending';
      const localProfile: DbUserProfile = {
        uid: `local:${acc.id}`,
        email: `${acc.username}@lokal`,
        displayName: acc.displayName,
        role,
        kodeOpd: role === 'opd' ? acc.kodeOpd : '',
        namaOpd: role === 'opd' ? acc.namaOpd : '',
        nip: acc.nip || '',
        jabatan: acc.jabatan || '',
        pangkatGolongan: acc.pangkatGolongan || '',
        noHp: acc.noHp || '',
        isLocalAccount: true,
        isSimulating: false,
        realRole: role,
        createdAt: acc.createdAt,
        updatedAt: acc.updatedAt,
      };
      req.localTokenHash = tokenHash;
      req.realProfile = localProfile;
      req.profile = localProfile;
      next();
      return;
    } catch (error) {
      console.error('Error verifying local session token:', error);
      res.status(500).json({ error: 'Gagal memverifikasi sesi akun sementara.' });
      return;
    }
  }

  // Branch 2: Firebase Google Auth ID Token
  let decoded: DecodedIdToken;
  try {
    decoded = await adminAuth.verifyIdToken(token);
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'Sesi login tidak valid atau sudah berakhir.' });
    return;
  }

  req.user = decoded;
  try {
    const email = (decoded.email || '').trim();
    const isBootstrappedAdmin =
      decoded.email_verified === true &&
      email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
    const displayName = String(decoded.name || email.split('@')[0] || 'Pengguna').slice(0, 150);

    let realRow: DbUserProfile;
    const existing = await db.select().from(users).where(eq(users.uid, decoded.uid)).limit(1);
    if (existing.length > 0) {
      let row = existing[0];
      if (isBootstrappedAdmin && row.role !== 'admin') {
        const updated = await db
          .update(users)
          .set({ role: 'admin', updatedAt: new Date() })
          .where(eq(users.uid, decoded.uid))
          .returning();
        row = updated[0];
      }
      realRow = {
        ...(row as DbUserProfile),
        isLocalAccount: false,
        isSimulating: false,
        realRole: row.role as DbUserProfile['role'],
      };
    } else {
      const inserted = await db
        .insert(users)
        .values({
          uid: decoded.uid,
          email,
          displayName,
          role: isBootstrappedAdmin ? 'admin' : 'pending',
          kodeOpd: '',
          namaOpd: '',
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: { email },
        })
        .returning();
      const row = inserted[0];
      realRow = {
        ...(row as DbUserProfile),
        isLocalAccount: false,
        isSimulating: false,
        realRole: row.role as DbUserProfile['role'],
      };
    }

    req.realProfile = realRow;
    req.profile = realRow;

    // Admin-only server-verified test role simulation (strictly ignored for non-admins)
    if (realRow.role === 'admin') {
      const rawTestRole = String(req.headers['x-test-role'] || '').trim().toLowerCase();
      const rawTestOpd = String(req.headers['x-test-opd'] || '').trim();
      if (rawTestRole === 'perbend' || rawTestRole === 'kasda') {
        const labelMap: Record<string, string> = {
          perbend: 'Perbendaharaan',
          kasda: 'Kas Daerah',
        };
        req.profile = {
          ...realRow,
          role: rawTestRole,
          kodeOpd: '',
          namaOpd: '',
          displayName: `[Simulasi ${labelMap[rawTestRole]}] ${realRow.displayName}`.slice(0, 150),
          isSimulating: true,
          realRole: 'admin',
        };
      } else if (rawTestRole === 'opd' && rawTestOpd) {
        const foundOpd = await db
          .select()
          .from(opdList)
          .where(eq(opdList.kodeOpd, rawTestOpd))
          .limit(1);
        if (foundOpd.length > 0) {
          req.profile = {
            ...realRow,
            role: 'opd',
            kodeOpd: foundOpd[0].kodeOpd,
            namaOpd: foundOpd[0].namaOpd,
            displayName: `[Simulasi Perangkat Daerah] ${foundOpd[0].namaOpd}`.slice(0, 150),
            isSimulating: true,
            realRole: 'admin',
          };
        }
      }
    }

    next();
  } catch (error) {
    console.error('Error loading user profile:', error);
    res.status(500).json({ error: 'Gagal memuat profil pengguna dari database.' });
  }
};

export function isStaffAllOpd(role: string): boolean {
  return role === 'admin' || role === 'perbend' || role === 'kasda';
}

export function isCermatRole(role: string): boolean {
  return role === 'admin' || role === 'opd' || role === 'perbend' || role === 'kasda';
}
