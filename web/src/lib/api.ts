import type { ApiResponse } from '../types';

const TOKEN_KEY = 'focus_access_token';
const REFRESH_KEY = 'focus_refresh_token';

let refreshPromise: Promise<boolean> | null = null;

function getAccessToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_KEY);
}

export function setTokens(access: string, refresh: string): void {
  localStorage.setItem(TOKEN_KEY, access);
  localStorage.setItem(REFRESH_KEY, refresh);
}

export function clearTokens(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

export function hasTokens(): boolean {
  return !!getAccessToken();
}

async function attemptRefresh(): Promise<boolean> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return false;

  try {
    const res = await fetch('/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });

    if (!res.ok) {
      clearTokens();
      return false;
    }

    const json = await res.json() as ApiResponse<{ accessToken: string; refreshToken: string }>;
    if (json.success && json.data) {
      setTokens(json.data.accessToken, json.data.refreshToken);
      return true;
    }

    clearTokens();
    return false;
  } catch {
    clearTokens();
    return false;
  }
}

export async function refreshIfNeeded(): Promise<boolean> {
  // Deduplicate concurrent refresh attempts
  if (refreshPromise) return refreshPromise;
  refreshPromise = attemptRefresh().finally(() => { refreshPromise = null; });
  return refreshPromise;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<ApiResponse<T>> {
  const headers: Record<string, string> = {};
  const token = getAccessToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  let fetchOptions: RequestInit;
  if (body instanceof FormData) {
    fetchOptions = { method, headers, body };
  } else {
    headers['Content-Type'] = 'application/json';
    fetchOptions = { method, headers, body: body ? JSON.stringify(body) : undefined };
  }

  let res = await fetch(path, fetchOptions);

  // On 401, try refreshing the token once
  if (res.status === 401 && getRefreshToken()) {
    const refreshed = await refreshIfNeeded();
    if (refreshed) {
      const newToken = getAccessToken();
      if (newToken) headers['Authorization'] = `Bearer ${newToken}`;
      res = await fetch(path, { method, headers, body: body instanceof FormData ? body : (body ? JSON.stringify(body) : undefined) });
    }
  }

  if (res.status === 401) {
    clearTokens();
    window.location.href = '/login';
    return { success: false, error: 'Session expired' };
  }

  const json = await res.json() as ApiResponse<T>;
  return json;
}

/**
 * Fire-and-forget POST that uses fetch keepalive, so the request can outlive
 * a page unload. Returns nothing — on failure the server-side sweeper will
 * eventually reconcile. Goes through the same base path as `api.*` so
 * deployment topology stays in one place.
 */
function keepalivePost(path: string): void {
  const token = getAccessToken();
  if (!token) return;
  try {
    void fetch(path, {
      method: 'POST',
      keepalive: true,
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // best effort — sweeper will catch it
  }
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body),
  delete: <T>(path: string) => request<T>('DELETE', path),

  upload: <T>(path: string, formData: FormData) => request<T>('POST', path, formData),
  keepalivePost,
};
