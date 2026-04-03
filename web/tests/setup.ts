import '@testing-library/jest-dom/vitest';
import { vi, beforeEach } from 'vitest';

// Node 25 has a native localStorage stub that doesn't work without --localstorage-file.
// Vitest's jsdom environment provides a proper implementation, but it can be shadowed
// by the Node global. We explicitly replace it here with a fully functional in-memory
// storage so all tests (including non-DOM tests that import modules using localStorage)
// work correctly.
const makeStorage = () => {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => store[key] ?? null,
    setItem: (key: string, value: string) => { store[key] = String(value); },
    removeItem: (key: string) => { delete store[key]; },
    clear: () => { store = {}; },
    get length() { return Object.keys(store).length; },
    key: (index: number) => Object.keys(store)[index] ?? null,
  };
};

const localStorageMock = makeStorage();
vi.stubGlobal('localStorage', localStorageMock);

// Mock fetch globally
global.fetch = vi.fn();

// Reset storage and mocks between tests
beforeEach(() => {
  localStorageMock.clear();
  vi.clearAllMocks();
});
