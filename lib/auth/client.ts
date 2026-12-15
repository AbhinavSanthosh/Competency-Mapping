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

const TOKEN_KEY = 'accessToken';
const USER_KEY = 'user';
const MAX_AGE = 7 * 24 * 60 * 60;

export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser(): SessionUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as SessionUser) : null;
  } catch {
    return null;
  }
}

export function saveSession(token: string, user: SessionUser) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(TOKEN_KEY, token);
  sessionStorage.setItem(USER_KEY, JSON.stringify(user));
  document.cookie = `${TOKEN_KEY}=${encodeURIComponent(token)}; path=/; max-age=${MAX_AGE}; samesite=lax`;
}

export function clearSession() {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
  document.cookie = `${TOKEN_KEY}=; path=/; max-age=0; samesite=lax`;
}

export async function getCsrfToken(): Promise<string> {
  const res = await fetch(`${API_BASE}/auth/csrf`, { credentials: 'include' });
  if (!res.ok) throw new Error('Could not start a secure session');
  const data = await res.json();
  return data.token as string;
}

export async function postJson<T = any>(path: string, body: unknown): Promise<{ res: Response; data: T }> {
  const csrf = await getCsrfToken();
  const token = getToken();
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'x-csrf-token': csrf,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body ?? {}),
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { res, data };
}

export async function apiGet<T = any>(path: string): Promise<{ res: Response; data: T }> {
  const token = getToken();
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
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
