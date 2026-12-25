import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const BOOTSTRAPPED_ADMIN_EMAIL = 'hendra.keumamuju@gmail.com';

// Held strictly in JS memory (never persisted to localStorage / sessionStorage)
let localSessionToken: string | null = null;
type TestRoleOverride = '' | 'perbend' | 'kasda' | 'opd';

let testRoleHeader: { role: TestRoleOverride; kodeOpd: string } = {
  role: '',
  kodeOpd: '',
};

export function setLocalSessionToken(token: string | null): void {
  localSessionToken = token;
}

export function getLocalSessionToken(): string | null {
  return localSessionToken;
}

export function setTestRoleOverride(role: TestRoleOverride, kodeOpd = ''): void {
  testRoleHeader = { role, kodeOpd };
}

export function getTestRoleOverride(): { role: TestRoleOverride; kodeOpd: string } {
  return testRoleHeader;
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);

  if (localSessionToken) {
    headers.set('Authorization', `Bearer ${localSessionToken}`);
  } else {
    await auth.authStateReady();
    const user = auth.currentUser;
    if (!user) {
      throw new Error('Silakan masuk terlebih dahulu.');
    }
    const token = await user.getIdToken();
    headers.set('Authorization', `Bearer ${token}`);
    if (testRoleHeader.role) {
      headers.set('X-Test-Role', testRoleHeader.role);
      if (testRoleHeader.role === 'opd' && testRoleHeader.kodeOpd) {
        headers.set('X-Test-Opd', testRoleHeader.kodeOpd);
      }
    }
  }

  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}
