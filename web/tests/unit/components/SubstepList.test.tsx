import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SubstepList } from '../../../src/components/SubstepList';
import { useTaskDetailStore } from '../../../src/stores/task-detail';
import type { SubStep } from '../../../src/types';

vi.mock('../../../src/lib/supabase', async () => import('../../mocks/supabase'));

const substep: SubStep = {
  id: 'ss1',
  user_id: 'u1',
  task_id: 't1',
  text: 'Write tests',
  completed: false,
  completed_at: null,
  sort_order: 1000,
  created_at: '2024-01-01T00:00:00Z',
};

beforeEach(() => {
  useTaskDetailStore.setState({
    substeps: [substep],
    deleteSubstep: vi.fn().mockResolvedValue(undefined),
  });
});

describe('SubstepList delete confirmation', () => {
  it('opens a confirmation dialog instead of deleting immediately', async () => {
    const user = userEvent.setup();
    render(<SubstepList taskId="t1" />);

    await user.click(screen.getByRole('button', { name: /delete sub-step/i }));

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(useTaskDetailStore.getState().deleteSubstep).not.toHaveBeenCalled();
  });

  it('does not delete when Cancel is clicked', async () => {
    const user = userEvent.setup();
    render(<SubstepList taskId="t1" />);

    await user.click(screen.getByRole('button', { name: /delete sub-step/i }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(useTaskDetailStore.getState().deleteSubstep).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('deletes when Confirm is clicked', async () => {
    const user = userEvent.setup();
    render(<SubstepList taskId="t1" />);

    await user.click(screen.getByRole('button', { name: /delete sub-step/i }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));

    expect(useTaskDetailStore.getState().deleteSubstep).toHaveBeenCalledWith('ss1');
  });
});
