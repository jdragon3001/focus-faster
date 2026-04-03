import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useAuthStore } from '../../../src/stores/auth';

// Mock the api module so we control all HTTP calls
vi.mock('../../../src/lib/api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/lib/api')>();
  return {
    ...real,
    api: {
      get: vi.fn(),
      post: vi.fn(),
      put: vi.fn(),
      patch: vi.fn(),
      delete: vi.fn(),
      upload: vi.fn(),
    },
  };
});

import { api, setTokens } from '../../../src/lib/api';

const mockApi = api as {
  get: ReturnType<typeof vi.fn>;
  post: ReturnType<typeof vi.fn>;
};

const testUser = { id: 'u1', email: 'test@example.com', displayName: 'Test User' };

beforeEach(() => {
  // Reset Zustand store to initial state
  useAuthStore.setState({ user: null, isAuthenticated: false, isLoading: true });
  localStorage.removeItem('focus_access_token');
  localStorage.removeItem('focus_refresh_token');
  vi.clearAllMocks();
});

describe('initial state', () => {
  it('has null user, isAuthenticated false, isLoading true', () => {
    const state = useAuthStore.getState();
    expect(state.user).toBeNull();
    expect(state.isAuthenticated).toBe(false);
    expect(state.isLoading).toBe(true);
  });
});

describe('login', () => {
  it('sets user and isAuthenticated on success', async () => {
    mockApi.post.mockResolvedValueOnce({
      success: true,
      data: { user: testUser, accessToken: 'acc', refreshToken: 'ref' },
    });

    const error = await useAuthStore.getState().login('test@example.com', 'password');

    expect(error).toBeNull();
    const state = useAuthStore.getState();
    expect(state.user).toEqual(testUser);
    expect(state.isAuthenticated).toBe(true);
    expect(localStorage.getItem('focus_access_token')).toBe('acc');
    expect(localStorage.getItem('focus_refresh_token')).toBe('ref');
  });

  it('returns error string and does not change state on failure', async () => {
    mockApi.post.mockResolvedValueOnce({ success: false, error: 'Invalid credentials' });

    const error = await useAuthStore.getState().login('bad@example.com', 'wrong');

    expect(error).toBe('Invalid credentials');
    const state = useAuthStore.getState();
    expect(state.user).toBeNull();
    expect(state.isAuthenticated).toBe(false);
  });

  it('returns fallback error message when api response has no error field', async () => {
    mockApi.post.mockResolvedValueOnce({ success: false });

    const error = await useAuthStore.getState().login('x@x.com', 'x');
    expect(error).toBe('Login failed');
  });
});

describe('register', () => {
  it('sets user and isAuthenticated on success', async () => {
    mockApi.post.mockResolvedValueOnce({
      success: true,
      data: { user: testUser, accessToken: 'acc2', refreshToken: 'ref2' },
    });

    const error = await useAuthStore.getState().register('new@example.com', 'password', 'New User');

    expect(error).toBeNull();
    const state = useAuthStore.getState();
    expect(state.user).toEqual(testUser);
    expect(state.isAuthenticated).toBe(true);
  });

  it('returns error string on failure', async () => {
    mockApi.post.mockResolvedValueOnce({ success: false, error: 'Email taken' });

    const error = await useAuthStore.getState().register('taken@example.com', 'pw');
    expect(error).toBe('Email taken');
  });

  it('returns fallback error message when api response has no error field', async () => {
    mockApi.post.mockResolvedValueOnce({ success: false });

    const error = await useAuthStore.getState().register('x@x.com', 'x');
    expect(error).toBe('Registration failed');
  });
});

describe('logout', () => {
  it('clears user, isAuthenticated, and tokens', async () => {
    useAuthStore.setState({ user: testUser, isAuthenticated: true, isLoading: false });
    setTokens('acc', 'ref');
    mockApi.post.mockResolvedValueOnce({ success: true });

    await useAuthStore.getState().logout();

    const state = useAuthStore.getState();
    expect(state.user).toBeNull();
    expect(state.isAuthenticated).toBe(false);
    expect(localStorage.getItem('focus_access_token')).toBeNull();
  });

  it('clears tokens even if the logout API call fails', async () => {
    useAuthStore.setState({ user: testUser, isAuthenticated: true, isLoading: false });
    setTokens('acc', 'ref');
    mockApi.post.mockRejectedValueOnce(new Error('network'));

    await useAuthStore.getState().logout();

    expect(localStorage.getItem('focus_access_token')).toBeNull();
    expect(useAuthStore.getState().user).toBeNull();
  });
});

describe('checkAuth', () => {
  it('sets user from /auth/me when access token exists', async () => {
    setTokens('valid-access', 'valid-refresh');
    mockApi.get.mockResolvedValueOnce({ success: true, data: testUser });

    await useAuthStore.getState().checkAuth();

    const state = useAuthStore.getState();
    expect(state.user).toEqual(testUser);
    expect(state.isAuthenticated).toBe(true);
    expect(state.isLoading).toBe(false);
  });

  it('sets isLoading false without changing auth when no tokens', async () => {
    // No tokens in localStorage
    await useAuthStore.getState().checkAuth();

    const state = useAuthStore.getState();
    expect(state.isLoading).toBe(false);
    expect(state.isAuthenticated).toBe(false);
    expect(mockApi.get).not.toHaveBeenCalled();
  });

  it('clears tokens and stays unauthenticated when /auth/me returns failure', async () => {
    setTokens('expired-access', 'expired-refresh');
    mockApi.get.mockResolvedValueOnce({ success: false, error: 'Unauthorized' });

    await useAuthStore.getState().checkAuth();

    const state = useAuthStore.getState();
    expect(state.user).toBeNull();
    expect(state.isAuthenticated).toBe(false);
    expect(state.isLoading).toBe(false);
    expect(localStorage.getItem('focus_access_token')).toBeNull();
  });
});
