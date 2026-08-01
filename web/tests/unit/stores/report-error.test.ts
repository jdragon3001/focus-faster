import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { PostgrestError } from '@supabase/supabase-js';
import { reportError } from '../../../src/stores/report-error';
import { useToastStore } from '../../../src/stores/toast';

const fakeError: PostgrestError = {
  message: 'RLS violation',
  details: '',
  hint: '',
  code: '42501',
  name: 'PostgrestError',
};

beforeEach(() => {
  useToastStore.setState({ toasts: [] });
});

describe('reportError', () => {
  it('returns false and pushes nothing when there is no error', () => {
    const result = reportError(null, 'save the task');

    expect(result).toBe(false);
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });

  it('returns true and pushes an error toast when there is an error', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const result = reportError(fakeError, 'save the task');

    expect(result).toBe(true);
    const { toasts } = useToastStore.getState();
    expect(toasts).toHaveLength(1);
    expect(toasts[0].type).toBe('error');
    expect(toasts[0].message).toBe('Could not save the task. Please try again.');

    consoleSpy.mockRestore();
  });

  it('does not push more than one toast per call', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    reportError(fakeError, 'delete the log entry');

    expect(useToastStore.getState().toasts).toHaveLength(1);
    expect(useToastStore.getState().toasts[0].message).toBe('Could not delete the log entry. Please try again.');

    vi.mocked(console.error).mockRestore();
  });
});
