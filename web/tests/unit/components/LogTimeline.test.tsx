import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LogTimeline } from '../../../src/components/LogTimeline';
import { useTaskDetailStore } from '../../../src/stores/task-detail';
import type { LogEntry } from '../../../src/types';

vi.mock('../../../src/lib/supabase', async () => import('../../mocks/supabase'));
vi.mock('../../../src/hooks/useVoiceCommand', () => ({
  useVoiceCommand: () => ({
    phase: 'idle',
    duration: 0,
    summary: null,
    error: null,
    activeSource: null,
    toggle: vi.fn(),
    cancel: vi.fn(),
  }),
}));

const entry: LogEntry = {
  id: 'log1',
  user_id: 'u1',
  task_id: 't1',
  transcript: 'Did the thing',
  cleaned_text: null,
  created_at: new Date().toISOString(),
} as LogEntry;

beforeEach(() => {
  useTaskDetailStore.setState({
    logEntries: [entry],
    currentDetailTaskId: 't1',
    deleteLogEntry: vi.fn().mockResolvedValue(undefined),
  });
});

describe('LogTimeline delete confirmation', () => {
  it('opens a confirmation dialog instead of deleting immediately', async () => {
    const user = userEvent.setup();
    render(<LogTimeline />);

    await user.click(screen.getByTitle('Delete'));

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(useTaskDetailStore.getState().deleteLogEntry).not.toHaveBeenCalled();
  });

  it('does not delete when Cancel is clicked', async () => {
    const user = userEvent.setup();
    render(<LogTimeline />);

    await user.click(screen.getByTitle('Delete'));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(useTaskDetailStore.getState().deleteLogEntry).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('deletes when Confirm is clicked', async () => {
    const user = userEvent.setup();
    render(<LogTimeline />);

    await user.click(screen.getByTitle('Delete'));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));

    expect(useTaskDetailStore.getState().deleteLogEntry).toHaveBeenCalledWith('log1');
  });
});
