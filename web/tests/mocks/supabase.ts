import { vi } from 'vitest';

type MockResult = { data: unknown; error: null; count?: number } | { data: null; error: { message: string }; count?: null };

let nextResult: MockResult = { data: null, error: null };

export function setMockResult(result: MockResult) {
  nextResult = result;
}

function createChain(): Record<string, ReturnType<typeof vi.fn>> {
  const chain: Record<string, ReturnType<typeof vi.fn>> = {};
  const methods = ['select', 'insert', 'update', 'upsert', 'delete', 'eq', 'neq', 'in', 'is', 'not',
    'gt', 'gte', 'lt', 'lte', 'or', 'order', 'limit', 'range', 'single', 'maybeSingle', 'head'];

  for (const method of methods) {
    chain[method] = vi.fn().mockImplementation(() => {
      if (method === 'single' || method === 'maybeSingle' || method === 'head') {
        return Promise.resolve(nextResult);
      }
      return chain;
    });
  }

  chain.then = vi.fn().mockImplementation((resolve) => resolve(nextResult));
  Object.defineProperty(chain, Symbol.toStringTag, { value: 'Promise' });

  return chain;
}

export const mockFrom = vi.fn().mockImplementation(() => createChain());

export const mockAuth = {
  getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
  signInWithPassword: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
  signUp: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
  signOut: vi.fn().mockResolvedValue({ error: null }),
  onAuthStateChange: vi.fn().mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
};

export const mockFunctions = {
  invoke: vi.fn().mockResolvedValue({ data: null, error: null }),
};

export const mockChannel = vi.fn().mockReturnValue({
  on: vi.fn().mockReturnThis(),
  subscribe: vi.fn().mockReturnThis(),
});
export const mockRemoveChannel = vi.fn();

export const supabase = {
  from: mockFrom,
  auth: mockAuth,
  functions: mockFunctions,
  channel: mockChannel,
  removeChannel: mockRemoveChannel,
};
