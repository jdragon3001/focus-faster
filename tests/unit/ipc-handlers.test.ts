import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { initDatabase } from '../../electron/db';
import { initState, getState } from '../../electron/state';

// ─── Mock ipcMain to capture registered handlers ──────────────────

const handlers = new Map<string, (...args: unknown[]) => unknown>();

vi.mock('electron', async () => {
  const actual = await vi.importActual<typeof import('electron')>('electron');
  return {
    ...actual,
    ipcMain: {
      handle: (channel: string, handler: (...args: unknown[]) => unknown) => {
        handlers.set(channel, handler);
      },
      on: () => {},
      removeHandler: () => {},
    },
    BrowserWindow: {
      getAllWindows: () => [],
    },
    app: {
      getPath: () => '/tmp/focus-test',
      quit: () => {},
      on: () => {},
      getName: () => 'Focus',
      getVersion: () => '1.0.0',
    },
  };
});

// Mock OpenAI
const mockWhisperCreate = vi.fn();
vi.mock('openai', () => ({
  default: class MockOpenAI {
    audio = { transcriptions: { create: mockWhisperCreate } };
  },
}));

// Mock Claude functions
const mockAnalyzeTranscript = vi.fn();
const mockGenerateSessionSummary = vi.fn();
const mockParseNewTaskTranscript = vi.fn();

const mockGeneratePeriodSummary = vi.fn();

vi.mock('../../electron/claude', () => ({
  analyzeTranscript: (...args: unknown[]) => mockAnalyzeTranscript(...args),
  generateSessionSummary: (...args: unknown[]) => mockGenerateSessionSummary(...args),
  parseNewTaskTranscript: (...args: unknown[]) => mockParseNewTaskTranscript(...args),
  generatePeriodSummary: (...args: unknown[]) => mockGeneratePeriodSummary(...args),
}));

// Mock fs to avoid real I/O in state.ts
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
      createReadStream: () => ({}),
      unlinkSync: () => {},
    },
    existsSync: () => false,
    readFileSync: () => '{}',
    writeFileSync: () => {},
    mkdirSync: () => {},
    createReadStream: () => ({}),
    unlinkSync: () => {},
  };
});

import { registerIpcHandlers, setShortcutRegistrar, setDismissTimerClearer, setBlurSuppressionSetter } from '../../electron/ipc-handlers';

// Helper to invoke a registered IPC handler
function invoke(channel: string, ...args: unknown[]): unknown {
  const handler = handlers.get(channel);
  if (!handler) throw new Error(`No handler for channel: ${channel}`);
  // ipcMain handlers receive (_event, ...args)
  return handler({}, ...args);
}

beforeEach(() => {
  handlers.clear();
  initDatabase(':memory:');
  initState();
  registerIpcHandlers();
  mockWhisperCreate.mockReset();
  mockAnalyzeTranscript.mockReset();
  mockGenerateSessionSummary.mockReset();
  mockParseNewTaskTranscript.mockReset();
  mockGeneratePeriodSummary.mockReset();
});

// ─── State handlers ──────────────────────────────────────────────

describe('IPC: State handlers', () => {
  it('get-state returns current state', () => {
    const state = invoke('get-state');
    expect(state).toHaveProperty('currentTaskId');
    expect(state).toHaveProperty('tasks');
  });

  it('set-current-task updates currentTaskId', () => {
    invoke('set-current-task', 'task-123');
    expect(getState().currentTaskId).toBe('task-123');
  });

  it('set-overlay-mode updates overlayMode', () => {
    invoke('set-overlay-mode', 'task');
    expect(getState().overlayMode).toBe('task');
  });

  it('set-overlay-mode hidden clears blur suppression', () => {
    const mockBlur = vi.fn();
    setBlurSuppressionSetter(mockBlur);
    registerIpcHandlers(); // re-register with new setter
    invoke('set-overlay-mode', 'hidden');
    expect(mockBlur).toHaveBeenCalledWith(0);
  });

  it('save-overlay-position persists position', () => {
    invoke('save-overlay-position', { x: 200, y: 300 });
    expect(getState().overlayPosition).toEqual({ x: 200, y: 300 });
  });

  it('set-recording true clears dismiss timer', () => {
    const mockClear = vi.fn();
    setDismissTimerClearer(mockClear);
    registerIpcHandlers();
    invoke('set-recording', true);
    expect(getState().isRecording).toBe(true);
    expect(mockClear).toHaveBeenCalled();
  });

  it('set-recording false sets blur suppression', () => {
    const mockBlur = vi.fn();
    setBlurSuppressionSetter(mockBlur);
    registerIpcHandlers();
    invoke('set-recording', false);
    expect(getState().isRecording).toBe(false);
    expect(mockBlur).toHaveBeenCalled();
  });
});

// ─── Task handlers ──────────────────────────────────────────────

describe('IPC: Task handlers', () => {
  it('create-task creates and returns a task', () => {
    const task = invoke('create-task', 'My Task') as { id: string; title: string };
    expect(task).toBeTruthy();
    expect(task.title).toBe('My Task');
    expect(getState().currentTaskId).toBe(task.id);
  });

  it('create-task rejects empty title', () => {
    expect(invoke('create-task', '')).toBeNull();
    expect(invoke('create-task', '   ')).toBeNull();
  });

  it('update-task updates and returns task', () => {
    const task = invoke('create-task', 'Original') as { id: string };
    const updated = invoke('update-task', task.id, { title: 'Renamed' }) as { title: string };
    expect(updated.title).toBe('Renamed');
  });

  it('delete-task removes task and clears currentTaskId if active', () => {
    const task = invoke('create-task', 'Doomed') as { id: string };
    expect(getState().currentTaskId).toBe(task.id);
    invoke('delete-task', task.id);
    expect(getState().currentTaskId).toBeNull();
  });

  it('delete-task does not clear currentTaskId for other tasks', () => {
    const t1 = invoke('create-task', 'Keep') as { id: string };
    const t2 = invoke('create-task', 'Remove') as { id: string };
    // t2 is now current
    invoke('set-current-task', t1.id);
    invoke('delete-task', t2.id);
    expect(getState().currentTaskId).toBe(t1.id);
  });

  it('search-tasks returns matching tasks', () => {
    invoke('create-task', 'Fix login bug');
    invoke('create-task', 'Add dashboard');
    const results = invoke('search-tasks', 'login') as unknown[];
    expect(results).toHaveLength(1);
  });

  it('get-tasks returns all tasks', () => {
    invoke('create-task', 'A');
    invoke('create-task', 'B');
    const tasks = invoke('get-tasks') as unknown[];
    expect(tasks).toHaveLength(2);
  });
});

// ─── Substep handlers ────────────────────────────────────────────

describe('IPC: Substep handlers', () => {
  let taskId: string;

  beforeEach(() => {
    const task = invoke('create-task', 'Test task') as { id: string };
    taskId = task.id;
  });

  it('create-substep creates and returns substep', () => {
    const sub = invoke('create-substep', taskId, 'Step 1') as { text: string };
    expect(sub.text).toBe('Step 1');
  });

  it('get-substeps returns substeps for task', () => {
    invoke('create-substep', taskId, 'Step 1');
    invoke('create-substep', taskId, 'Step 2');
    const subs = invoke('get-substeps', taskId) as unknown[];
    expect(subs).toHaveLength(2);
  });

  it('update-substep updates and returns substep', () => {
    const sub = invoke('create-substep', taskId, 'Original') as { id: string };
    const updated = invoke('update-substep', sub.id, { text: 'Renamed' }) as { text: string };
    expect(updated.text).toBe('Renamed');
  });

  it('reorder-substep changes order', () => {
    const sub = invoke('create-substep', taskId, 'Step', 1000) as { id: string };
    const reordered = invoke('reorder-substep', sub.id, 5000) as { order: number };
    expect(reordered.order).toBe(5000);
  });

  it('delete-substep removes substep', () => {
    const sub = invoke('create-substep', taskId, 'Doomed') as { id: string };
    invoke('delete-substep', sub.id);
    const subs = invoke('get-substeps', taskId) as unknown[];
    expect(subs).toHaveLength(0);
  });
});

// ─── Session handlers ────────────────────────────────────────────

describe('IPC: Session handlers', () => {
  let taskId: string;

  beforeEach(() => {
    const task = invoke('create-task', 'Test task') as { id: string };
    taskId = task.id;
  });

  it('start-session creates session and sets activeSession', () => {
    const session = invoke('start-session', taskId) as { id: string; task_id: string };
    expect(session.task_id).toBe(taskId);
    expect(getState().activeSession).toEqual(session);
  });

  it('end-session clears activeSession and triggers summary', async () => {
    mockGenerateSessionSummary.mockResolvedValue('Some summary');
    const session = invoke('start-session', taskId) as { id: string };
    invoke('end-session', session.id);
    expect(getState().activeSession).toBeNull();
  });

  it('get-sessions returns sessions for task', () => {
    invoke('start-session', taskId);
    invoke('start-session', taskId);
    const sessions = invoke('get-sessions', taskId) as unknown[];
    expect(sessions).toHaveLength(2);
  });
});

// ─── Log Entry handlers ─────────────────────────────────────────

describe('IPC: Log Entry handlers', () => {
  let taskId: string;
  let sessionId: string;

  beforeEach(() => {
    const task = invoke('create-task', 'Test task') as { id: string };
    taskId = task.id;
    const session = invoke('start-session', taskId) as { id: string };
    sessionId = session.id;
  });

  it('save-log-entry creates and returns entry', () => {
    const entry = invoke('save-log-entry', taskId, sessionId, 'Did work') as { transcript: string };
    expect(entry.transcript).toBe('Did work');
  });

  it('update-log-entry updates entry', () => {
    const entry = invoke('save-log-entry', taskId, sessionId, 'Raw') as { id: string };
    const updated = invoke('update-log-entry', entry.id, { cleaned_text: 'Clean' }) as { cleaned_text: string };
    expect(updated.cleaned_text).toBe('Clean');
  });

  it('get-log-entries returns entries for task', () => {
    invoke('save-log-entry', taskId, sessionId, 'Entry 1');
    invoke('save-log-entry', taskId, sessionId, 'Entry 2');
    const entries = invoke('get-log-entries', taskId) as unknown[];
    expect(entries).toHaveLength(2);
  });
});

// ─── Settings handlers ──────────────────────────────────────────

describe('IPC: Settings handlers', () => {
  it('get-settings returns settings', () => {
    const settings = invoke('get-settings') as { overlayDismiss: number };
    expect(settings).toHaveProperty('overlayDismiss');
    expect(settings).toHaveProperty('shortcuts');
  });

  it('update-settings updates and returns settings', () => {
    const updated = invoke('update-settings', { overlayDismiss: 10 }) as { overlayDismiss: number };
    expect(updated.overlayDismiss).toBe(10);
  });

  it('update-settings detects duplicate shortcuts', () => {
    const result = invoke('update-settings', {
      shortcuts: {
        logUpdate: 'Alt+Space',
        newTask: 'Alt+Space', // duplicate!
        viewTask: 'Alt+B',
        mainWindow: 'Alt+V',
      },
    }) as { error?: string };
    expect(result.error).toContain('Duplicate shortcut');
  });

  it('update-settings re-registers shortcuts when changed', () => {
    const mockRegistrar = vi.fn(() => ({ logUpdate: true }));
    setShortcutRegistrar(mockRegistrar);
    registerIpcHandlers();
    invoke('update-settings', {
      shortcuts: {
        logUpdate: 'Ctrl+Space',
        newTask: 'Ctrl+N',
        viewTask: 'Ctrl+B',
        mainWindow: 'Ctrl+V',
      },
    });
    expect(mockRegistrar).toHaveBeenCalled();
  });

  it('get-shortcut-status returns status', () => {
    const status = invoke('get-shortcut-status');
    expect(status).toBeDefined();
  });

  it('reset-settings returns default settings', () => {
    invoke('update-settings', { overlayDismiss: 10 });
    const reset = invoke('reset-settings') as { overlayDismiss: number };
    expect(reset.overlayDismiss).toBe(3);
  });
});

// ─── Audio handlers ─────────────────────────────────────────────

describe('IPC: submit-audio', () => {
  it('returns error when no active task', async () => {
    const result = await invoke('submit-audio', new ArrayBuffer(8)) as { error: string };
    expect(result.error).toContain('No active task');
  });

  it('returns error when no OPENAI_API_KEY', async () => {
    const task = invoke('create-task', 'Test') as { id: string };
    invoke('start-session', task.id);
    delete process.env.OPENAI_API_KEY;
    const result = await invoke('submit-audio', new ArrayBuffer(8)) as { error: string };
    expect(result.error).toContain('OpenAI API key');
  });

  it('returns error on empty transcription', async () => {
    process.env.OPENAI_API_KEY = 'test-key';
    const task = invoke('create-task', 'Test') as { id: string };
    invoke('start-session', task.id);
    mockWhisperCreate.mockResolvedValue({ text: '' });

    const result = await invoke('submit-audio', new ArrayBuffer(2048)) as { error: string };
    expect(result.error).toContain('No speech detected');
  });

  it('returns error for too-small audio buffer', async () => {
    process.env.OPENAI_API_KEY = 'test-key';
    const task = invoke('create-task', 'Test') as { id: string };
    invoke('start-session', task.id);

    const result = await invoke('submit-audio', new ArrayBuffer(8)) as { error: string };
    expect(result.error).toContain('too short');
  });

  it('returns transcript on success', async () => {
    process.env.OPENAI_API_KEY = 'test-key';
    const task = invoke('create-task', 'Test') as { id: string };
    invoke('start-session', task.id);
    mockWhisperCreate.mockResolvedValue({ text: 'I did some work today' });
    mockAnalyzeTranscript.mockResolvedValue(null);

    const result = await invoke('submit-audio', new ArrayBuffer(2048)) as { transcript: string };
    expect(result.transcript).toBe('I did some work today');
  });

  it('processes Claude analysis with high-confidence substep completion', async () => {
    process.env.OPENAI_API_KEY = 'test-key';
    const task = invoke('create-task', 'Test') as { id: string };
    invoke('start-session', task.id);
    const sub = invoke('create-substep', task.id, 'Do the thing') as { id: string };

    mockWhisperCreate.mockResolvedValue({ text: 'I finished the thing' });
    mockAnalyzeTranscript.mockResolvedValue({
      cleaned_text: 'Finished the thing',
      task_match: { fits_current_task: true, confidence: 0.95, suggested_task_id: null },
      completed_substeps: [{ id: sub.id, confidence: 0.9 }],
      new_done_items: [],
      new_todo_items: [],
    });

    await invoke('submit-audio', new ArrayBuffer(2048));
    // Wait for the async .then() to resolve
    await vi.waitFor(() => {
      expect(mockAnalyzeTranscript).toHaveBeenCalled();
    });
    // Allow microtasks to flush
    await new Promise(r => setTimeout(r, 10));

    const subs = invoke('get-substeps', task.id) as Array<{ completed: boolean }>;
    expect(subs[0].completed).toBe(true);
  });

  it('processes Claude analysis with low-confidence substep (no auto-complete)', async () => {
    process.env.OPENAI_API_KEY = 'test-key';
    const task = invoke('create-task', 'Test') as { id: string };
    invoke('start-session', task.id);
    const sub = invoke('create-substep', task.id, 'Maybe done') as { id: string };

    mockWhisperCreate.mockResolvedValue({ text: 'Might have done it' });
    mockAnalyzeTranscript.mockResolvedValue({
      cleaned_text: 'Might have done it',
      task_match: { fits_current_task: true, confidence: 0.6, suggested_task_id: null },
      completed_substeps: [{ id: sub.id, confidence: 0.5 }],
      new_done_items: [],
      new_todo_items: [],
    });

    await invoke('submit-audio', new ArrayBuffer(2048));
    await new Promise(r => setTimeout(r, 10));

    const subs = invoke('get-substeps', task.id) as Array<{ completed: boolean }>;
    expect(subs[0].completed).toBe(false);
  });

  it('handles analysis error gracefully', async () => {
    process.env.OPENAI_API_KEY = 'test-key';
    const task = invoke('create-task', 'Test') as { id: string };
    invoke('start-session', task.id);
    mockWhisperCreate.mockResolvedValue({ text: 'Some work' });
    mockAnalyzeTranscript.mockRejectedValue(new Error('Analysis failed'));

    const result = await invoke('submit-audio', new ArrayBuffer(2048)) as { transcript: string };
    expect(result.transcript).toBe('Some work');
    // Should not throw — error is caught
    await new Promise(r => setTimeout(r, 10));
  });

  it('handles 401 error from OpenAI', async () => {
    process.env.OPENAI_API_KEY = 'test-key';
    const task = invoke('create-task', 'Test') as { id: string };
    invoke('start-session', task.id);
    mockWhisperCreate.mockRejectedValue(new Error('401 Unauthorized'));

    const result = await invoke('submit-audio', new ArrayBuffer(2048)) as { error: string };
    expect(result.error).toContain('Invalid OpenAI API key');
  });

  it('handles network error from OpenAI', async () => {
    process.env.OPENAI_API_KEY = 'test-key';
    const task = invoke('create-task', 'Test') as { id: string };
    invoke('start-session', task.id);
    mockWhisperCreate.mockRejectedValue(new Error('fetch failed'));

    const result = await invoke('submit-audio', new ArrayBuffer(2048)) as { error: string };
    expect(result.error).toContain('Network error');
  });

  afterEach(() => {
    delete process.env.OPENAI_API_KEY;
  });
});

describe('IPC: submit-new-task-audio', () => {
  it('returns error when no OPENAI_API_KEY', async () => {
    delete process.env.OPENAI_API_KEY;
    const result = await invoke('submit-new-task-audio', new ArrayBuffer(8)) as { error: string };
    expect(result.error).toContain('OpenAI API key');
  });

  it('returns error on empty transcription', async () => {
    process.env.OPENAI_API_KEY = 'test-key';
    mockWhisperCreate.mockResolvedValue({ text: '' });

    const result = await invoke('submit-new-task-audio', new ArrayBuffer(2048)) as { error: string };
    expect(result.error).toContain('No speech detected');
  });

  it('returns error for too-small audio buffer', async () => {
    process.env.OPENAI_API_KEY = 'test-key';

    const result = await invoke('submit-new-task-audio', new ArrayBuffer(8)) as { error: string };
    expect(result.error).toContain('too short');
  });

  it('creates task from parsed transcript', async () => {
    process.env.OPENAI_API_KEY = 'test-key';
    mockWhisperCreate.mockResolvedValue({ text: 'Working on homework for CS101' });
    mockParseNewTaskTranscript.mockResolvedValue({
      title: 'CS101 Homework',
      substeps: ['Read chapter 5', 'Do exercises'],
      possible_duplicate_of: null,
    });

    const result = await invoke('submit-new-task-audio', new ArrayBuffer(2048)) as {
      task: { id: string; title: string };
      substeps: string[];
    };
    expect(result.task.title).toBe('CS101 Homework');
    expect(result.substeps).toEqual(['Read chapter 5', 'Do exercises']);
    expect(getState().currentTaskId).toBe(result.task.id);
  });

  it('falls back to raw transcript when Claude returns null', async () => {
    process.env.OPENAI_API_KEY = 'test-key';
    mockWhisperCreate.mockResolvedValue({ text: 'Working on something' });
    mockParseNewTaskTranscript.mockResolvedValue(null);

    const result = await invoke('submit-new-task-audio', new ArrayBuffer(2048)) as {
      task: { title: string };
    };
    expect(result.task.title).toBe('Working on something');
  });

  it('handles parsed result with empty title', async () => {
    process.env.OPENAI_API_KEY = 'test-key';
    mockWhisperCreate.mockResolvedValue({ text: 'Working on stuff' });
    mockParseNewTaskTranscript.mockResolvedValue({ title: '   ', substeps: [], possible_duplicate_of: null });

    const result = await invoke('submit-new-task-audio', new ArrayBuffer(2048)) as { error: string };
    expect(result.error).toContain('Could not determine');
  });

  it('handles 401 error', async () => {
    process.env.OPENAI_API_KEY = 'test-key';
    mockWhisperCreate.mockRejectedValue(new Error('401 Unauthorized'));

    const result = await invoke('submit-new-task-audio', new ArrayBuffer(2048)) as { error: string };
    expect(result.error).toContain('Invalid OpenAI API key');
  });

  afterEach(() => {
    delete process.env.OPENAI_API_KEY;
  });
});

// ─── Report handlers ────────────────────────────────────────────

describe('IPC: Report handlers', () => {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfDay = today.toISOString();
  const endOfDay = new Date(today.getTime() + 86400000).toISOString();

  it('get-report-data returns empty report when no completed tasks', () => {
    invoke('create-task', 'Active task');
    const report = invoke('get-report-data', startOfDay, endOfDay) as { total_tasks: number; tasks: unknown[] };
    expect(report.total_tasks).toBe(0);
    expect(report.tasks).toHaveLength(0);
  });

  it('get-report-data returns completed tasks with correct structure', () => {
    const task = invoke('create-task', 'Done task') as { id: string };
    invoke('update-task', task.id, { status: 'completed', ended_at: new Date().toISOString() });

    const report = invoke('get-report-data', startOfDay, endOfDay) as {
      start_date: string;
      end_date: string;
      total_tasks: number;
      total_session_minutes: number;
      tasks: Array<{ task: { title: string }; group_name: string; session_minutes: number }>;
    };

    expect(report.total_tasks).toBe(1);
    expect(report.start_date).toBe(startOfDay);
    expect(report.end_date).toBe(endOfDay);
    expect(report.tasks[0].task.title).toBe('Done task');
    expect(report.tasks[0].group_name).toBeTruthy();
    expect(typeof report.total_session_minutes).toBe('number');
  });

  it('get-report-data filters by group_id', () => {
    const group = invoke('create-group', 'Special') as { id: string };
    const t1 = invoke('create-task', 'In group', group.id) as { id: string };
    const t2 = invoke('create-task', 'Default group') as { id: string };
    const endedAt = new Date().toISOString();
    invoke('update-task', t1.id, { status: 'completed', ended_at: endedAt });
    invoke('update-task', t2.id, { status: 'completed', ended_at: endedAt });

    const report = invoke('get-report-data', startOfDay, endOfDay, group.id) as { total_tasks: number };
    expect(report.total_tasks).toBe(1);
  });

  it('generate-report-summary returns null when no completed tasks', async () => {
    const result = await invoke('generate-report-summary', startOfDay, endOfDay) as string | null;
    expect(result).toBeNull();
    expect(mockGeneratePeriodSummary).not.toHaveBeenCalled();
  });

  it('generate-report-summary calls Claude and returns summary', async () => {
    mockGeneratePeriodSummary.mockResolvedValue('Built the login flow and fixed auth bugs.');

    const task = invoke('create-task', 'Build login') as { id: string };
    invoke('update-task', task.id, { status: 'completed', ended_at: new Date().toISOString() });

    const result = await invoke('generate-report-summary', startOfDay, endOfDay) as string;
    expect(result).toBe('Built the login flow and fixed auth bugs.');
    expect(mockGeneratePeriodSummary).toHaveBeenCalledTimes(1);
  });
});

// ─── Session summary wiring ─────────────────────────────────────

describe('IPC: Session summary on end-session', () => {
  it('triggers generateSessionSummary when session has log entries', async () => {
    mockGenerateSessionSummary.mockResolvedValue('Session completed successfully.');

    const task = invoke('create-task', 'Test task') as { id: string };
    const session = invoke('start-session', task.id) as { id: string };
    invoke('save-log-entry', task.id, session.id, 'Did some work');

    invoke('end-session', session.id);
    expect(getState().activeSession).toBeNull();

    await vi.waitFor(() => {
      expect(mockGenerateSessionSummary).toHaveBeenCalled();
    });
    await new Promise(r => setTimeout(r, 10));

    const args = mockGenerateSessionSummary.mock.calls[0][0];
    expect(args.taskTitle).toBe('Test task');
    expect(args.sessionLogs).toHaveLength(1);
  });

  it('does not trigger summary when session has no log entries', () => {
    mockGenerateSessionSummary.mockResolvedValue(null);

    const task = invoke('create-task', 'Empty session') as { id: string };
    const session = invoke('start-session', task.id) as { id: string };

    invoke('end-session', session.id);

    expect(mockGenerateSessionSummary).not.toHaveBeenCalled();
  });
});

// ─── Setter functions ───────────────────────────────────────────

describe('IPC: Setter functions', () => {
  it('setShortcutRegistrar accepts a function', () => {
    expect(() => setShortcutRegistrar(() => ({}))).not.toThrow();
  });

  it('setDismissTimerClearer accepts a function', () => {
    expect(() => setDismissTimerClearer(() => {})).not.toThrow();
  });

  it('setBlurSuppressionSetter accepts a function', () => {
    expect(() => setBlurSuppressionSetter(() => {})).not.toThrow();
  });
});
