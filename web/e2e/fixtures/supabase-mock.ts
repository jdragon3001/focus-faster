import { randomUUID } from 'node:crypto';
import type { Page, Route } from '@playwright/test';
import { AUTH_STORAGE_KEY, FAKE_USER, fakeSession } from './session';
import { makeGroup } from './data';

type Row = Record<string, unknown>;
type Store = Record<string, Row[]>;

const CONTROL_PARAMS = new Set(['select', 'order', 'offset', 'limit']);

function project(row: Row, selectParam: string | null): Row {
  if (!selectParam || selectParam === '*') return { ...row };
  const fields = selectParam
    .split(',')
    .map((f) => f.trim())
    .filter(Boolean);
  if (fields.length === 0 || fields.includes('*')) return { ...row };
  const out: Row = {};
  for (const f of fields) out[f] = row[f];
  return out;
}

function matchesSingle(cell: unknown, raw: string): boolean {
  const parts = raw.split('.');
  const op = parts[0];
  const rest = parts.slice(1).join('.');
  switch (op) {
    case 'eq':
      return String(cell) === rest;
    case 'neq':
      return String(cell) !== rest;
    case 'is':
      if (rest === 'null') return cell === null;
      if (rest === 'true') return cell === true;
      if (rest === 'false') return cell === false;
      return false;
    case 'not':
      return !matchesSingle(cell, rest);
    case 'ilike': {
      const needle = rest.replace(/^%|%$/g, '').toLowerCase();
      return String(cell ?? '').toLowerCase().includes(needle);
    }
    default:
      // Unsupported operator in this lightweight mock: don't filter it out.
      return true;
  }
}

function matchesOr(row: Row, raw: string): boolean {
  const inner = raw.replace(/^\(|\)$/g, '');
  const clauses = inner.split(',');
  return clauses.some((clause) => {
    const [field, ...rest] = clause.split('.');
    return matchesSingle(row[field], rest.join('.'));
  });
}

function rowMatches(row: Row, params: URLSearchParams): boolean {
  for (const [key, value] of params.entries()) {
    if (CONTROL_PARAMS.has(key)) continue;
    if (key === 'or') {
      if (!matchesOr(row, value)) return false;
      continue;
    }
    if (!matchesSingle(row[key], value)) return false;
  }
  return true;
}

function applyOrder(rows: Row[], orderParam: string | null): Row[] {
  if (!orderParam) return rows;
  const [column, dir] = orderParam.split('.');
  const sorted = [...rows].sort((a, b) => {
    const av = a[column];
    const bv = b[column];
    if (av === bv) return 0;
    return (av as string) > (bv as string) ? 1 : -1;
  });
  if (dir === 'desc') sorted.reverse();
  return sorted;
}

export interface RpcCall {
  name: string;
  body: unknown;
}

/**
 * groups -> tasks -> (substeps, log_entries), matching the foreign keys in
 * supabase/migrations/20260731000000_restore_group_delete_cascade.sql.
 */
function cascadeDelete(store: Store, table: string, deleted: Row[]): void {
  const removeWhere = (name: string, predicate: (r: Row) => boolean): Row[] => {
    const rows = store[name];
    if (!rows) return [];
    const hit = rows.filter(predicate);
    const keep = rows.filter((r) => !hit.includes(r));
    rows.length = 0;
    rows.push(...keep);
    return hit;
  };

  if (table === 'groups') {
    const groupIds = new Set(deleted.map((g) => g.id));
    const tasks = removeWhere('tasks', (t) => groupIds.has(t.group_id as string));
    cascadeDelete(store, 'tasks', tasks);
    return;
  }

  if (table === 'tasks') {
    const taskIds = new Set(deleted.map((t) => t.id));
    removeWhere('substeps', (s) => taskIds.has(s.task_id as string));
    removeWhere('log_entries', (l) => taskIds.has(l.task_id as string));
  }
}

async function handleRest(route: Route, store: Store, rpcCalls: RpcCall[]) {
  const request = route.request();
  const url = new URL(request.url());
  const segments = url.pathname.split('/').filter(Boolean); // ['rest', 'v1', 'tasks'] or ['rest', 'v1', 'rpc', '<fn>']

  if (segments[2] === 'rpc') {
    const name = segments[3] ?? '';
    const body = (request.postDataJSON() ?? {}) as Row;
    rpcCalls.push({ name, body });
    await route.fulfill({ status: 200, contentType: 'application/json', body: 'null' });
    return;
  }

  const table = segments[2];
  const rows = store[table];
  if (!rows) {
    await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    return;
  }

  const method = request.method();
  const headers = request.headers();
  const accept = headers['accept'] ?? '';
  const wantsSingle = accept.includes('vnd.pgrst.object+json');
  const selectParam = url.searchParams.get('select');

  if (method === 'GET') {
    let filtered = rows.filter((r) => rowMatches(r, url.searchParams));
    filtered = applyOrder(filtered, url.searchParams.get('order'));
    const total = filtered.length;

    const offsetParam = url.searchParams.get('offset');
    const limitParam = url.searchParams.get('limit');
    let page = filtered;
    let rangeStart = 0;
    if (offsetParam !== null || limitParam !== null) {
      rangeStart = offsetParam ? Number(offsetParam) : 0;
      const limit = limitParam ? Number(limitParam) : filtered.length;
      page = filtered.slice(rangeStart, rangeStart + limit);
    }
    const projected = page.map((r) => project(r, selectParam));

    if (wantsSingle) {
      const row = projected[0];
      if (!row) {
        await route.fulfill({
          status: 406,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'no rows', details: '', hint: '', code: 'PGRST116' }),
        });
        return;
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(row) });
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: {
        'content-range': `${rangeStart}-${rangeStart + Math.max(page.length - 1, 0)}/${total}`,
        // postgrest-js reads the total count off this header. Real Supabase
        // sends it; without it here the browser's CORS same-origin-only
        // response-header allowlist hides it from supabase-js, `count` comes
        // back null, and pagination (Load more) silently never appears.
        'access-control-expose-headers': 'content-range',
      },
      body: JSON.stringify(projected),
    });
    return;
  }

  if (method === 'POST') {
    const body = request.postDataJSON();
    const items = Array.isArray(body) ? body : [body];
    const now = new Date().toISOString();
    const prefer = headers['prefer'] ?? '';
    const isUpsert = prefer.includes('resolution=');

    const result = items.map((item: Row) => {
      if (isUpsert) {
        const key = 'id' in item ? 'id' : 'user_id' in item ? 'user_id' : null;
        const existing = key ? rows.find((r) => r[key] === item[key]) : undefined;
        if (existing) {
          Object.assign(existing, item, { updated_at: now });
          return existing;
        }
      }
      const created = { id: randomUUID(), created_at: now, updated_at: now, ...item };
      rows.push(created);
      return created;
    });

    const projected = result.map((r: Row) => project(r, selectParam));
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify(wantsSingle ? projected[0] : projected),
    });
    return;
  }

  if (method === 'PATCH') {
    const body = request.postDataJSON();
    const now = new Date().toISOString();
    const matching = rows.filter((r) => rowMatches(r, url.searchParams));
    for (const r of matching) Object.assign(r, body, { updated_at: now });
    const projected = matching.map((r) => project(r, selectParam));
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(wantsSingle ? projected[0] : projected),
    });
    return;
  }

  if (method === 'DELETE') {
    const matching = rows.filter((r) => rowMatches(r, url.searchParams));
    const remaining = rows.filter((r) => !matching.includes(r));
    rows.length = 0;
    rows.push(...remaining);

    // Mirror the server's ON DELETE CASCADE chain. Without this the mock would
    // let a test claim tasks survive a group delete when in production they do
    // not — the exact assertion this fixture exists to make trustworthy.
    cascadeDelete(store, table, matching);

    await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    return;
  }

  await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
}

async function handleAuth(route: Route) {
  const url = new URL(route.request().url());
  if (url.pathname.endsWith('/logout')) {
    await route.fulfill({ status: 204, body: '' });
    return;
  }
  if (url.pathname.endsWith('/user') && route.request().method() === 'GET') {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FAKE_USER) });
    return;
  }
  // Token refresh / signup / recovery aren't exercised by these journeys — a
  // harmless default keeps any unexpected call from reaching the real API.
  await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
}

const DEFAULT_FUNCTION_RESPONSES: Record<string, unknown> = {
  transcribe: { transcript: 'Mock transcript.' },
  'voice-command': { transcript: 'Mock transcript.', actions: [], summary: 'Done' },
  'report-summary': { summary: 'Mock report summary.' },
  'delete-account': { success: true },
};

export interface FunctionCall {
  name: string;
  body: unknown;
}

export interface MockData {
  groups?: Row[];
  tasks?: Row[];
  substeps?: Row[];
  logEntries?: Row[];
  userSettings?: Row[];
}

export interface MockOptions {
  /** Defaults to true. Set false to exercise the signed-out journey. */
  signedIn?: boolean;
  data?: MockData;
  /** Override a specific edge function's canned JSON response. */
  functionResponses?: Record<string, unknown>;
  /**
   * Defaults to 'denied': getUserMedia always rejects, so specs that never
   * touch the mic don't need to think about it. Voice-logging specs set
   * 'granted' and pair it with `page.context().grantPermissions(['microphone'])`
   * — combined with the `--use-fake-device-for-media-stream` flag in
   * playwright.config.ts, a real (fake-hardware-backed) MediaRecorder runs
   * without touching actual hardware.
   */
  micPermission?: 'granted' | 'denied';
}

export interface SupabaseMock {
  store: Store;
  functionCalls: FunctionCall[];
  rpcCalls: RpcCall[];
}

/**
 * Installs a full network double for Supabase: seeds a signed-in session via
 * localStorage (so supabase-js resolves it without a network round trip),
 * and intercepts REST/auth/functions/realtime traffic with an in-memory
 * PostgREST-ish store. Call before `page.goto`.
 */
export async function mockSupabase(page: Page, options: MockOptions = {}): Promise<SupabaseMock> {
  const signedIn = options.signedIn ?? true;

  const store: Store = {
    groups: options.data?.groups ?? [makeGroup()],
    tasks: options.data?.tasks ?? [],
    substeps: options.data?.substeps ?? [],
    log_entries: options.data?.logEntries ?? [],
    user_settings: options.data?.userSettings ?? [],
  };
  const functionCalls: FunctionCall[] = [];
  const rpcCalls: RpcCall[] = [];
  const functionResponses = { ...DEFAULT_FUNCTION_RESPONSES, ...options.functionResponses };

  if (signedIn) {
    await page.addInitScript(
      ({ key, session }) => {
        window.localStorage.setItem(key, JSON.stringify(session));
      },
      { key: AUTH_STORAGE_KEY, session: fakeSession() },
    );
  }

  // getUserMedia would otherwise prompt for real hardware permission in CI.
  if (options.micPermission !== 'granted') {
    await page.addInitScript(() => {
      const deny = () =>
        Promise.reject(Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }));
      if (navigator.mediaDevices) {
        navigator.mediaDevices.getUserMedia = deny;
      } else {
        Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: deny }, configurable: true });
      }
    });
  }

  // Realtime subscriptions open a WebSocket; there's nothing in these
  // journeys that depends on receiving a push, so just prevent a real
  // connection attempt to Supabase's servers.
  await page.context().routeWebSocket(/realtime\/v1/, () => {});

  await page.route('**/auth/v1/**', handleAuth);
  await page.route('**/rest/v1/**', (route) => handleRest(route, store, rpcCalls));
  await page.route('**/functions/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const name = url.pathname.split('/').filter(Boolean).pop() ?? '';
    functionCalls.push({ name, body: route.request().postDataJSON() });
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(functionResponses[name] ?? {}),
    });
  });

  return { store, functionCalls, rpcCalls };
}
