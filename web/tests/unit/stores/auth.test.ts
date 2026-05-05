import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockSignInWithPassword = vi.fn();
const mockSignUp = vi.fn();
const mockSignOut = vi.fn();
const mockGetUser = vi.fn();
const mockOnAuthStateChange = vi.fn().mockReturnValue({
  data: { subscription: { unsubscribe: vi.fn() } },
});

vi.mock('../../../src/lib/supabase', () => ({
  supabase: {
    auth: {
      signInWithPassword: (...args: unknown[]) => mockSignInWithPassword(...args),
      signUp: (...args: unknown[]) => mockSignUp(...args),
      signOut: (...args: unknown[]) => mockSignOut(...args),
      getUser: (...args: unknown[]) => mockGetUser(...args),
      onAuthStateChange: (...args: unknown[]) => mockOnAuthStateChange(...args),
    },
    from: vi.fn(),
    channel: vi.fn().mockReturnValue({ on: vi.fn().mockReturnThis(), subscribe: vi.fn() }),
    removeChannel: vi.fn(),
  },
}));

import { useAuthStore } from '../../../src/stores/auth';

const testSupaUser = {
  id: 'u1',
  email: 'test@example.com',
  user_metadata: { display_name: 'Test User' },
};

beforeEach(() => {
  useAuthStore.setState({ user: null, isAuthenticated: false, isLoading: true });
  vi.clearAllMocks();
  mockOnAuthStateChange.mockReturnValue({
    data: { subscription: { unsubscribe: vi.fn() } },
  });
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
    mockSignInWithPassword.mockResolvedValueOnce({
      data: { user: testSupaUser, session: {} },
      error: null,
    });

    const error = await useAuthStore.getState().login('test@example.com', 'password');

    expect(error).toBeNull();
    const state = useAuthStore.getState();
    expect(state.user).toEqual({ id: 'u1', email: 'test@example.com', displayName: 'Test User' });
    expect(state.isAuthenticated).toBe(true);
  });

  it('returns error string on failure', async () => {
    mockSignInWithPassword.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { message: 'Invalid credentials' },
    });

    const error = await useAuthStore.getState().login('bad@example.com', 'wrong');
    expect(error).toBe('Invalid credentials');
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });
});

describe('register', () => {
  it('sets user and isAuthenticated on success', async () => {
    mockSignUp.mockResolvedValueOnce({
      data: { user: testSupaUser, session: {} },
      error: null,
    });

    const error = await useAuthStore.getState().register('new@example.com', 'password', 'New User');

    expect(error).toBeNull();
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
  });

  it('returns error string on failure', async () => {
    mockSignUp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { message: 'Email taken' },
    });

    const error = await useAuthStore.getState().register('taken@example.com', 'pw');
    expect(error).toBe('Email taken');
  });
});

describe('logout', () => {
  it('clears user and isAuthenticated', async () => {
    useAuthStore.setState({
      user: { id: 'u1', email: 'test@example.com', displayName: 'Test User' },
      isAuthenticated: true,
      isLoading: false,
    });
    mockSignOut.mockResolvedValueOnce({ error: null });

    await useAuthStore.getState().logout();

    const state = useAuthStore.getState();
    expect(state.user).toBeNull();
    expect(state.isAuthenticated).toBe(false);
    expect(mockSignOut).toHaveBeenCalled();
  });
});

describe('checkAuth', () => {
  it('sets user when Supabase returns a valid user', async () => {
    mockGetUser.mockResolvedValueOnce({
      data: { user: testSupaUser },
    });

    await useAuthStore.getState().checkAuth();

    const state = useAuthStore.getState();
    expect(state.user).toEqual({ id: 'u1', email: 'test@example.com', displayName: 'Test User' });
    expect(state.isAuthenticated).toBe(true);
    expect(state.isLoading).toBe(false);
  });

  it('stays unauthenticated when Supabase returns no user', async () => {
    mockGetUser.mockResolvedValueOnce({
      data: { user: null },
    });

    await useAuthStore.getState().checkAuth();

    const state = useAuthStore.getState();
    expect(state.user).toBeNull();
    expect(state.isAuthenticated).toBe(false);
    expect(state.isLoading).toBe(false);
  });
});

describe('initialize', () => {
  it('returns an unsubscribe function', () => {
    const unsubscribe = useAuthStore.getState().initialize();
    expect(typeof unsubscribe).toBe('function');
    expect(mockOnAuthStateChange).toHaveBeenCalled();
  });
});
