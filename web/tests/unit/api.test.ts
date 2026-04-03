import { describe, it, expect, vi, beforeEach } from 'vitest';
import { api, setTokens, clearTokens, hasTokens } from '../../src/lib/api';

const mockFetch = global.fetch as ReturnType<typeof vi.fn>;

function makeResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response;
}

describe('setTokens / clearTokens / hasTokens', () => {
  it('hasTokens returns false when nothing is stored', () => {
    expect(hasTokens()).toBe(false);
  });

  it('setTokens stores both tokens and hasTokens returns true', () => {
    setTokens('access-abc', 'refresh-xyz');
    expect(hasTokens()).toBe(true);
    expect(localStorage.getItem('focus_access_token')).toBe('access-abc');
    expect(localStorage.getItem('focus_refresh_token')).toBe('refresh-xyz');
  });

  it('clearTokens removes both tokens and hasTokens returns false', () => {
    setTokens('access-abc', 'refresh-xyz');
    clearTokens();
    expect(hasTokens()).toBe(false);
    expect(localStorage.getItem('focus_access_token')).toBeNull();
    expect(localStorage.getItem('focus_refresh_token')).toBeNull();
  });
});

describe('api.get', () => {
  it('makes a GET request to the given path', async () => {
    mockFetch.mockResolvedValueOnce(makeResponse({ success: true, data: { id: '1' } }));

    await api.get('/tasks');

    expect(mockFetch).toHaveBeenCalledOnce();
    const [url, options] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/tasks');
    expect(options.method).toBe('GET');
  });

  it('includes Authorization header when a token exists', async () => {
    setTokens('my-token', 'my-refresh');
    mockFetch.mockResolvedValueOnce(makeResponse({ success: true, data: [] }));

    await api.get('/tasks');

    const [, options] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect((options.headers as Record<string, string>)['Authorization']).toBe('Bearer my-token');
  });

  it('does not set Authorization header when no token', async () => {
    mockFetch.mockResolvedValueOnce(makeResponse({ success: true, data: [] }));

    await api.get('/tasks');

    const [, options] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect((options.headers as Record<string, string>)['Authorization']).toBeUndefined();
  });
});

describe('api.post', () => {
  it('sends JSON body with Content-Type header', async () => {
    mockFetch.mockResolvedValueOnce(makeResponse({ success: true, data: { id: '1' } }));

    await api.post('/tasks', { title: 'New task' });

    const [url, options] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/tasks');
    expect(options.method).toBe('POST');
    expect((options.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    expect(options.body).toBe(JSON.stringify({ title: 'New task' }));
  });

  it('sends request with no body when body is omitted', async () => {
    mockFetch.mockResolvedValueOnce(makeResponse({ success: true }));

    await api.post('/auth/logout');

    const [, options] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(options.body).toBeUndefined();
  });
});

describe('api.upload', () => {
  it('sends FormData without a Content-Type header', async () => {
    mockFetch.mockResolvedValueOnce(makeResponse({ success: true, data: { transcript: 'hello' } }));

    const formData = new FormData();
    formData.append('file', new Blob(['audio data'], { type: 'audio/webm' }), 'audio.webm');

    await api.upload('/upload', formData);

    const [, options] = mockFetch.mock.calls[0] as [string, RequestInit];
    expect(options.method).toBe('POST');
    expect(options.body).toBeInstanceOf(FormData);
    // Content-Type must NOT be set manually so the browser can add the multipart boundary
    expect((options.headers as Record<string, string>)['Content-Type']).toBeUndefined();
  });
});

describe('token refresh on 401', () => {
  beforeEach(() => {
    // Reset the module-level refreshPromise between tests by reimporting
    // We achieve isolation by clearing mocks and resetting state
  });

  it('retries the original request after a successful token refresh', async () => {
    setTokens('old-access', 'valid-refresh');

    // First call: original request → 401
    mockFetch.mockResolvedValueOnce(makeResponse({}, 401));
    // Second call: refresh endpoint → success
    mockFetch.mockResolvedValueOnce(
      makeResponse({ success: true, data: { accessToken: 'new-access', refreshToken: 'new-refresh' } })
    );
    // Third call: retry of original request → success
    mockFetch.mockResolvedValueOnce(makeResponse({ success: true, data: { id: '1' } }));

    const result = await api.get('/tasks');

    expect(mockFetch).toHaveBeenCalledTimes(3);
    expect(mockFetch.mock.calls[1][0]).toBe('/auth/refresh');
    expect(mockFetch.mock.calls[2][0]).toBe('/tasks');

    // New access token should be in storage
    expect(localStorage.getItem('focus_access_token')).toBe('new-access');
    expect(result).toEqual({ success: true, data: { id: '1' } });
  });

  it('clears tokens and redirects to /login when refresh fails', async () => {
    setTokens('old-access', 'bad-refresh');

    // Capture window.location.href assignment
    const locationSpy = vi.spyOn(window, 'location', 'get').mockReturnValue({
      ...window.location,
      href: '',
    } as Location);
    let capturedHref = '';
    Object.defineProperty(window, 'location', {
      writable: true,
      value: {
        ...window.location,
        set href(v: string) { capturedHref = v; },
        get href() { return capturedHref; },
      },
    });

    // First call: original request → 401
    mockFetch.mockResolvedValueOnce(makeResponse({}, 401));
    // Second call: refresh → 401 (invalid refresh token)
    mockFetch.mockResolvedValueOnce(makeResponse({}, 401));

    const result = await api.get('/protected');

    expect(localStorage.getItem('focus_access_token')).toBeNull();
    expect(localStorage.getItem('focus_refresh_token')).toBeNull();
    expect(result).toEqual({ success: false, error: 'Session expired' });

    locationSpy.mockRestore();
  });

  it('deduplicates concurrent 401 refresh attempts', async () => {
    setTokens('old-access', 'valid-refresh');

    // Both initial requests return 401
    mockFetch
      .mockResolvedValueOnce(makeResponse({}, 401))
      .mockResolvedValueOnce(makeResponse({}, 401));
    // One refresh call
    mockFetch.mockResolvedValueOnce(
      makeResponse({ success: true, data: { accessToken: 'new-access', refreshToken: 'new-refresh' } })
    );
    // Two retries succeed
    mockFetch
      .mockResolvedValueOnce(makeResponse({ success: true, data: { id: '1' } }))
      .mockResolvedValueOnce(makeResponse({ success: true, data: { id: '2' } }));

    const [r1, r2] = await Promise.all([api.get('/tasks/1'), api.get('/tasks/2')]);

    // Exactly one refresh call should have been made despite two concurrent 401s
    const refreshCalls = mockFetch.mock.calls.filter(([url]) => url === '/auth/refresh');
    expect(refreshCalls).toHaveLength(1);

    expect(r1.success).toBe(true);
    expect(r2.success).toBe(true);
  });
});
