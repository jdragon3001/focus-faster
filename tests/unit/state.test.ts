import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  initState,
  getState,
  updateState,
  getSettings,
  updateSettings,
  resetSettings,
  setTasksFetcher,
  DEFAULT_SETTINGS,
} from '../../electron/state';

// Mock fs to prevent actual file I/O during tests
vi.mock('fs', async () => {
  const actual = await vi.importActual<typeof import('fs')>('fs');
  return {
    ...actual,
    default: {
      ...actual,
      existsSync: () => false,
      readFileSync: () => '{}',
      writeFileSync: () => {},
      mkdirSync: () => {},
    },
    existsSync: () => false,
    readFileSync: () => '{}',
    writeFileSync: () => {},
    mkdirSync: () => {},
  };
});

beforeEach(() => {
  initState();
});

describe('State management', () => {
  it('initializes with default state', () => {
    const state = getState();
    expect(state.currentTaskId).toBeNull();
    expect(state.activeSession).toBeNull();
    expect(state.tasks).toEqual([]);
    expect(state.overlayMode).toBe('hidden');
    expect(state.isRecording).toBe(false);
    expect(state.isTranscribing).toBe(false);
  });

  it('updates state partially', () => {
    updateState({ currentTaskId: 'task-1' });
    expect(getState().currentTaskId).toBe('task-1');
    // Other fields unchanged
    expect(getState().isRecording).toBe(false);
  });

  it('updates overlay position', () => {
    updateState({ overlayPosition: { x: 100, y: 200 } });
    const state = getState();
    expect(state.overlayPosition).toEqual({ x: 100, y: 200 });
  });

  it('uses tasksFetcher for fresh task data', () => {
    const mockTasks = [
      { id: '1', group_id: null, title: 'Task 1', description: null, status: 'active' as const, created_at: '', ended_at: null },
    ];
    setTasksFetcher(() => mockTasks);

    const state = getState();
    expect(state.tasks).toEqual(mockTasks);
  });

  it('getState returns a copy (not a reference)', () => {
    const state1 = getState();
    const state2 = getState();
    expect(state1).toEqual(state2);
    expect(state1).not.toBe(state2);
  });
});

describe('Settings', () => {
  it('returns default settings initially', () => {
    const settings = getSettings();
    expect(settings).toEqual(DEFAULT_SETTINGS);
  });

  it('updates settings partially', () => {
    const updated = updateSettings({ overlayDismiss: 5 });
    expect(updated.overlayDismiss).toBe(5);
    // Other settings unchanged
    expect(updated.shortcuts).toEqual(DEFAULT_SETTINGS.shortcuts);
  });

  it('merges shortcut updates with existing shortcuts', () => {
    const updated = updateSettings({
      shortcuts: { logUpdate: 'Ctrl+L', newTask: DEFAULT_SETTINGS.shortcuts.newTask, viewTask: DEFAULT_SETTINGS.shortcuts.viewTask, mainWindow: DEFAULT_SETTINGS.shortcuts.mainWindow },
    });
    expect(updated.shortcuts.logUpdate).toBe('Ctrl+L');
    // Other shortcuts still present
    expect(updated.shortcuts.newTask).toBe(DEFAULT_SETTINGS.shortcuts.newTask);
  });

  it('resets settings to defaults', () => {
    updateSettings({ overlayDismiss: 10 });
    const reset = resetSettings();
    expect(reset).toEqual(DEFAULT_SETTINGS);
  });

  it('getSettings returns a copy', () => {
    const s1 = getSettings();
    const s2 = getSettings();
    expect(s1).toEqual(s2);
    expect(s1).not.toBe(s2);
  });
});
