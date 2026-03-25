import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock fs before importing the module
const mockWriteFileSync = vi.fn();
const mockReadFileSync = vi.fn();
const mockExistsSync = vi.fn();
const mockMkdirSync = vi.fn();

vi.mock('fs', async () => {
  const actual = await vi.importActual<typeof import('fs')>('fs');
  return {
    ...actual,
    default: {
      ...actual,
      existsSync: (...args: unknown[]) => mockExistsSync(...args),
      readFileSync: (...args: unknown[]) => mockReadFileSync(...args),
      writeFileSync: (...args: unknown[]) => mockWriteFileSync(...args),
      mkdirSync: (...args: unknown[]) => mockMkdirSync(...args),
    },
    existsSync: (...args: unknown[]) => mockExistsSync(...args),
    readFileSync: (...args: unknown[]) => mockReadFileSync(...args),
    writeFileSync: (...args: unknown[]) => mockWriteFileSync(...args),
    mkdirSync: (...args: unknown[]) => mockMkdirSync(...args),
  };
});

import { saveApiKeys, loadApiKeys } from '../../electron/keys';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('saveApiKeys', () => {
  it('creates directory and writes keys to file', () => {
    saveApiKeys({ openaiApiKey: 'sk-test', anthropicApiKey: 'sk-ant-test' });

    expect(mockMkdirSync).toHaveBeenCalledWith(
      expect.any(String),
      { recursive: true }
    );
    expect(mockWriteFileSync).toHaveBeenCalledWith(
      expect.stringContaining('keys.json'),
      JSON.stringify({ openaiApiKey: 'sk-test', anthropicApiKey: 'sk-ant-test' }),
      'utf-8'
    );
  });

  it('saves empty keys', () => {
    saveApiKeys({ openaiApiKey: '', anthropicApiKey: '' });

    expect(mockWriteFileSync).toHaveBeenCalledWith(
      expect.stringContaining('keys.json'),
      JSON.stringify({ openaiApiKey: '', anthropicApiKey: '' }),
      'utf-8'
    );
  });
});

describe('loadApiKeys', () => {
  it('returns empty keys when file does not exist', () => {
    mockExistsSync.mockReturnValue(false);

    const keys = loadApiKeys();
    expect(keys).toEqual({ openaiApiKey: '', anthropicApiKey: '' });
  });

  it('loads keys from existing file', () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue(
      JSON.stringify({ openaiApiKey: 'sk-loaded', anthropicApiKey: 'sk-ant-loaded' })
    );

    const keys = loadApiKeys();
    expect(keys).toEqual({ openaiApiKey: 'sk-loaded', anthropicApiKey: 'sk-ant-loaded' });
  });

  it('returns empty keys when file contains invalid JSON', () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockReturnValue('not valid json{{{');

    const keys = loadApiKeys();
    expect(keys).toEqual({ openaiApiKey: '', anthropicApiKey: '' });
  });

  it('returns empty keys when readFileSync throws', () => {
    mockExistsSync.mockReturnValue(true);
    mockReadFileSync.mockImplementation(() => { throw new Error('EACCES'); });

    const keys = loadApiKeys();
    expect(keys).toEqual({ openaiApiKey: '', anthropicApiKey: '' });
  });
});
