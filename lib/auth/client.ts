import { API_BASE } from '@/lib/config';

export interface SessionUser {
  id: string;
  username: string;
  name: string;
  fullName?: string;
  email: string;
  phone?: string | null;
  class?: string;
  roles?: string[];
  emailVerified?: boolean;
  hasPassword?: boolean;
}

const USER_KEY = 'user';

export function getStoredUser(): SessionUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as SessionUser) : null;
  } catch {
    return null;
  }
}

// The session itself lives in the httpOnly `cmp_session` cookie set by the
// backend. Nothing token-like is stored in localStorage or in a cookie that
// JavaScript can read, so an XSS cannot exfiltrate the session.
export function saveSession(user: SessionUser) {
  if (typeof window === 'undefined') return;
  sessionStorage.setItem(USER_KEY, JSON.stringify(user));
  // Drop tokens left behind by older builds.
  localStorage.removeItem('accessToken');
  document.cookie = 'accessToken=; path=/; max-age=0; samesite=lax';
}

export function clearSession() {
  if (typeof window === 'undefined') return;
  sessionStorage.removeItem(USER_KEY);
  localStorage.removeItem('accessToken');
  document.cookie = 'accessToken=; path=/; max-age=0; samesite=lax';
}

export async function getCsrfToken(): Promise<string> {
  const res = await fetch(`${API_BASE}/auth/csrf`, { credentials: 'include' });
  if (!res.ok) throw new Error('Could not start a secure session');
  const data = await res.json();
  return data.token as string;
}

export async function postJson<T = any>(path: string, body: unknown): Promise<{ res: Response; data: T }> {
  const csrf = await getCsrfToken();
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'x-csrf-token': csrf,
    },
    body: JSON.stringify(body ?? {}),
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { res, data };
}

export async function apiGet<T = any>(path: string): Promise<{ res: Response; data: T }> {
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { res, data };
}

export async function getMe(): Promise<SessionUser | null> {
  try {
    const { res, data } = await apiGet<{ Status: boolean; User: SessionUser }>('/auth/me');
    if (!res.ok || !data.User) return null;
    sessionStorage.setItem(USER_KEY, JSON.stringify(data.User));
    return data.User;
  } catch {
    return null;
  }
}

export async function logout() {
  try {
    await postJson('/auth/logout', {});
  } catch {
    // ignore network errors on logout
  } finally {
    clearSession();
  }
}

export function firstName(name?: string | null) {
  return String(name || '').trim().split(/\s+/)[0] || 'there';
}
