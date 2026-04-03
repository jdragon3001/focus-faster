import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useToastStore } from '../../../src/stores/toast';

beforeEach(() => {
  useToastStore.setState({ toasts: [] });
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('addToast', () => {
  it('adds a toast to the list', () => {
    useToastStore.getState().addToast('Hello world', 'success');
    const { toasts } = useToastStore.getState();
    expect(toasts).toHaveLength(1);
    expect(toasts[0].message).toBe('Hello world');
    expect(toasts[0].type).toBe('success');
    expect(typeof toasts[0].id).toBe('string');
  });

  it('defaults type to info when not specified', () => {
    useToastStore.getState().addToast('Info message');
    expect(useToastStore.getState().toasts[0].type).toBe('info');
  });

  it('assigns unique ids to multiple toasts', () => {
    useToastStore.getState().addToast('First');
    useToastStore.getState().addToast('Second');

    const ids = useToastStore.getState().toasts.map((t) => t.id);
    expect(new Set(ids).size).toBe(2);
  });

  it('auto-removes the toast after 3 seconds', () => {
    useToastStore.getState().addToast('Temporary');
    expect(useToastStore.getState().toasts).toHaveLength(1);

    vi.advanceTimersByTime(3000);

    expect(useToastStore.getState().toasts).toHaveLength(0);
  });

  it('does not remove toast before 3 seconds have elapsed', () => {
    useToastStore.getState().addToast('Still here');

    vi.advanceTimersByTime(2999);
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });

  it('only removes the specific toast that timed out, not others', () => {
    useToastStore.getState().addToast('First');
    vi.advanceTimersByTime(1500);
    useToastStore.getState().addToast('Second');

    // First toast's 3s expires
    vi.advanceTimersByTime(1501);
    const remaining = useToastStore.getState().toasts;
    expect(remaining).toHaveLength(1);
    expect(remaining[0].message).toBe('Second');
  });
});

describe('removeToast', () => {
  it('removes a toast by id', () => {
    useToastStore.getState().addToast('To be removed', 'error');
    const { toasts } = useToastStore.getState();
    const id = toasts[0].id;

    useToastStore.getState().removeToast(id);

    expect(useToastStore.getState().toasts).toHaveLength(0);
  });

  it('does not affect other toasts when removing one', () => {
    useToastStore.getState().addToast('Keep me');
    useToastStore.getState().addToast('Remove me');
    const removeId = useToastStore.getState().toasts[1].id;

    useToastStore.getState().removeToast(removeId);

    const remaining = useToastStore.getState().toasts;
    expect(remaining).toHaveLength(1);
    expect(remaining[0].message).toBe('Keep me');
  });

  it('is a no-op when removing a non-existent id', () => {
    useToastStore.getState().addToast('Existing');
    useToastStore.getState().removeToast('non-existent-id');
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });
});
