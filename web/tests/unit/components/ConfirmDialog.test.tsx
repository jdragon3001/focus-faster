import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ConfirmDialog } from '../../../src/components/ConfirmDialog';

function TriggerAndDialog({ show }: { show: boolean }) {
  return (
    <div>
      <button>Open dialog</button>
      {show && (
        <ConfirmDialog title="Delete this item?" message="This cannot be undone." onConfirm={vi.fn()} onCancel={vi.fn()} />
      )}
    </div>
  );
}

describe('ConfirmDialog', () => {
  it('moves focus to the Cancel button on open', () => {
    render(<ConfirmDialog title="t" message="m" onConfirm={vi.fn()} onCancel={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });

  it('calls onCancel when Escape is pressed', () => {
    const onCancel = vi.fn();
    render(<ConfirmDialog title="t" message="m" onConfirm={vi.fn()} onCancel={onCancel} />);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('does not call onCancel on Escape while busy', () => {
    const onCancel = vi.fn();
    render(<ConfirmDialog title="t" message="m" busy onConfirm={vi.fn()} onCancel={onCancel} />);

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(onCancel).not.toHaveBeenCalled();
  });

  it('traps Tab focus inside the dialog', () => {
    render(<ConfirmDialog title="t" message="m" onConfirm={vi.fn()} onCancel={vi.fn()} />);
    const cancelBtn = screen.getByRole('button', { name: 'Cancel' });
    const deleteBtn = screen.getByRole('button', { name: 'Delete' });

    deleteBtn.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(cancelBtn).toHaveFocus();

    cancelBtn.focus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(deleteBtn).toHaveFocus();
  });

  it('returns focus to the trigger once the dialog unmounts', () => {
    const { rerender } = render(<TriggerAndDialog show={false} />);
    const trigger = screen.getByRole('button', { name: 'Open dialog' });
    trigger.focus();
    expect(trigger).toHaveFocus();

    rerender(<TriggerAndDialog show={true} />);
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();

    rerender(<TriggerAndDialog show={false} />);
    expect(trigger).toHaveFocus();
  });

  it('disables both buttons when busy', () => {
    render(<ConfirmDialog title="t" message="m" busy onConfirm={vi.fn()} onCancel={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Working…' })).toBeDisabled();
  });
});
