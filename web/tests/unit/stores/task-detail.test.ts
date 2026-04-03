import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useTaskDetailStore } from '../../../src/stores/task-detail';
import type { SubStep, Session, LogEntry } from '../../../src/types';

vi.mock('../../../src/lib/api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/lib/api')>();
  return {
    ...real,
    api: {
      get: vi.fn(),
      post: vi.fn(),
      put: vi.fn(),
      patch: vi.fn(),
      delete: vi.fn(),
      upload: vi.fn(),
    },
  };
});

import { api } from '../../../src/lib/api';
const mockApi = api as Record<string, ReturnType<typeof vi.fn>>;

// Helpers
const makeSubstep = (overrides: Partial<SubStep> = {}): SubStep => ({
  id: 'ss1',
  task_id: 't1',
  text: 'Do something',
  completed: false,
  completed_at: null,
  order: 1000,
  created_at: '2024-01-01T00:00:00Z',
  ...overrides,
});

const makeSession = (overrides: Partial<Session> = {}): Session => ({
  id: 'ses1',
  task_id: 't1',
  started_at: '2024-01-01T10:00:00Z',
  ended_at: null,
  summary: null,
  ...overrides,
});

const makeLogEntry = (overrides: Partial<LogEntry> = {}): LogEntry => ({
  id: 'log1',
  task_id: 't1',
  session_id: 'ses1',
  transcript: 'raw transcript',
  cleaned_text: null,
  created_at: '2024-01-01T10:01:00Z',
  ...overrides,
});

beforeEach(() => {
  useTaskDetailStore.setState({
    substeps: [],
    sessions: [],
    logEntries: [],
    activeSession: null,
    loading: false,
  });
  vi.clearAllMocks();
});

describe('fetchTaskDetail', () => {
  it('fetches substeps, sessions, and logs in parallel', async () => {
    mockApi.get
      .mockResolvedValueOnce({ success: true, data: [makeSubstep()] })
      .mockResolvedValueOnce({ success: true, data: [makeSession({ ended_at: '2024-01-01T11:00:00Z' })] })
      .mockResolvedValueOnce({ success: true, data: [makeLogEntry()] });

    await useTaskDetailStore.getState().fetchTaskDetail('t1');

    expect(mockApi.get).toHaveBeenCalledTimes(3);
    expect(mockApi.get).toHaveBeenCalledWith('/tasks/t1/substeps?limit=200');
    expect(mockApi.get).toHaveBeenCalledWith('/tasks/t1/sessions?limit=200');
    expect(mockApi.get).toHaveBeenCalledWith('/tasks/t1/logs?limit=200');

    const s = useTaskDetailStore.getState();
    expect(s.substeps).toHaveLength(1);
    expect(s.sessions).toHaveLength(1);
    expect(s.logEntries).toHaveLength(1);
    expect(s.loading).toBe(false);
  });

  it('sets activeSession to the session without ended_at', async () => {
    const ended = makeSession({ id: 'ses-old', ended_at: '2024-01-01T09:00:00Z' });
    const active = makeSession({ id: 'ses-active', ended_at: null });

    mockApi.get
      .mockResolvedValueOnce({ success: true, data: [] })
      .mockResolvedValueOnce({ success: true, data: [ended, active] })
      .mockResolvedValueOnce({ success: true, data: [] });

    await useTaskDetailStore.getState().fetchTaskDetail('t1');

    expect(useTaskDetailStore.getState().activeSession?.id).toBe('ses-active');
  });

  it('sets activeSession to null when all sessions have ended_at', async () => {
    const ended = makeSession({ ended_at: '2024-01-01T09:00:00Z' });

    mockApi.get
      .mockResolvedValueOnce({ success: true, data: [] })
      .mockResolvedValueOnce({ success: true, data: [ended] })
      .mockResolvedValueOnce({ success: true, data: [] });

    await useTaskDetailStore.getState().fetchTaskDetail('t1');

    expect(useTaskDetailStore.getState().activeSession).toBeNull();
  });

  it('uses empty arrays when API calls fail', async () => {
    mockApi.get
      .mockResolvedValueOnce({ success: false })
      .mockResolvedValueOnce({ success: false })
      .mockResolvedValueOnce({ success: false });

    await useTaskDetailStore.getState().fetchTaskDetail('t1');

    const s = useTaskDetailStore.getState();
    expect(s.substeps).toEqual([]);
    expect(s.sessions).toEqual([]);
    expect(s.logEntries).toEqual([]);
    expect(s.loading).toBe(false);
  });
});

describe('clear', () => {
  it('resets all state to empty defaults', () => {
    useTaskDetailStore.setState({
      substeps: [makeSubstep()],
      sessions: [makeSession()],
      logEntries: [makeLogEntry()],
      activeSession: makeSession(),
    });

    useTaskDetailStore.getState().clear();

    const s = useTaskDetailStore.getState();
    expect(s.substeps).toEqual([]);
    expect(s.sessions).toEqual([]);
    expect(s.logEntries).toEqual([]);
    expect(s.activeSession).toBeNull();
  });
});

describe('SSE substep handlers', () => {
  it('handleSubstepCreated appends substep', () => {
    const ss = makeSubstep({ id: 'new-ss' });
    useTaskDetailStore.getState().handleSubstepCreated({ taskId: 't1', substep: ss });
    expect(useTaskDetailStore.getState().substeps).toContainEqual(ss);
  });

  it('handleSubstepUpdated replaces matching substep', () => {
    const original = makeSubstep({ id: 'ss1', text: 'Old text' });
    useTaskDetailStore.setState({ substeps: [original] });

    const updated = makeSubstep({ id: 'ss1', text: 'Updated text', completed: true });
    useTaskDetailStore.getState().handleSubstepUpdated({ taskId: 't1', substep: updated });

    const ss = useTaskDetailStore.getState().substeps.find((s) => s.id === 'ss1');
    expect(ss?.text).toBe('Updated text');
    expect(ss?.completed).toBe(true);
  });

  it('handleSubstepDeleted removes matching substep', () => {
    useTaskDetailStore.setState({ substeps: [makeSubstep({ id: 'ss1' }), makeSubstep({ id: 'ss2' })] });

    useTaskDetailStore.getState().handleSubstepDeleted({ taskId: 't1', substepId: 'ss1' });

    expect(useTaskDetailStore.getState().substeps.map((s) => s.id)).toEqual(['ss2']);
  });
});

describe('SSE session handlers', () => {
  it('handleSessionStarted appends session and sets activeSession', () => {
    const session = makeSession({ id: 'ses-new' });
    useTaskDetailStore.getState().handleSessionStarted({ taskId: 't1', session });

    const s = useTaskDetailStore.getState();
    expect(s.sessions).toContainEqual(session);
    expect(s.activeSession).toEqual(session);
  });

  it('handleSessionEnded updates session in list and clears activeSession', () => {
    const active = makeSession({ id: 'ses1', ended_at: null });
    useTaskDetailStore.setState({ sessions: [active], activeSession: active });

    const ended = makeSession({ id: 'ses1', ended_at: '2024-01-01T11:00:00Z' });
    useTaskDetailStore.getState().handleSessionEnded({ taskId: 't1', session: ended });

    const s = useTaskDetailStore.getState();
    expect(s.sessions.find((ses) => ses.id === 'ses1')?.ended_at).toBe('2024-01-01T11:00:00Z');
    expect(s.activeSession).toBeNull();
  });

  it('handleSessionEnded does not clear activeSession when a different session ends', () => {
    const ses1 = makeSession({ id: 'ses1' });
    const ses2 = makeSession({ id: 'ses2', ended_at: null });
    useTaskDetailStore.setState({ sessions: [ses1, ses2], activeSession: ses2 });

    const endedSes1 = makeSession({ id: 'ses1', ended_at: '2024-01-01T11:00:00Z' });
    useTaskDetailStore.getState().handleSessionEnded({ taskId: 't1', session: endedSes1 });

    expect(useTaskDetailStore.getState().activeSession?.id).toBe('ses2');
  });

  it('handleSessionSummary updates session summary without touching activeSession', () => {
    const ses = makeSession({ id: 'ses1', ended_at: '2024-01-01T11:00:00Z' });
    useTaskDetailStore.setState({ sessions: [ses], activeSession: null });

    const withSummary = { ...ses, summary: 'Great work done' };
    useTaskDetailStore.getState().handleSessionSummary({ taskId: 't1', session: withSummary });

    expect(useTaskDetailStore.getState().sessions.find((s) => s.id === 'ses1')?.summary).toBe('Great work done');
    expect(useTaskDetailStore.getState().activeSession).toBeNull();
  });
});

describe('SSE log entry handlers', () => {
  it('handleLogEntryCreated appends entry', () => {
    const entry = makeLogEntry({ id: 'log-new' });
    useTaskDetailStore.getState().handleLogEntryCreated({ taskId: 't1', entry });
    expect(useTaskDetailStore.getState().logEntries).toContainEqual(entry);
  });

  it('handleLogEntryUpdated replaces matching entry', () => {
    const original = makeLogEntry({ id: 'log1', transcript: 'old' });
    useTaskDetailStore.setState({ logEntries: [original] });

    const updated = makeLogEntry({ id: 'log1', transcript: 'updated transcript' });
    useTaskDetailStore.getState().handleLogEntryUpdated({ taskId: 't1', entry: updated });

    expect(useTaskDetailStore.getState().logEntries.find((e) => e.id === 'log1')?.transcript).toBe('updated transcript');
  });

  it('handleLogEntryDeleted removes matching entry', () => {
    useTaskDetailStore.setState({
      logEntries: [makeLogEntry({ id: 'log1' }), makeLogEntry({ id: 'log2' })],
    });

    useTaskDetailStore.getState().handleLogEntryDeleted({ taskId: 't1', entryId: 'log1' });

    expect(useTaskDetailStore.getState().logEntries.map((e) => e.id)).toEqual(['log2']);
  });

  it('handleTranscriptAnalyzed sets cleaned_text on matching entry', () => {
    const entry = makeLogEntry({ id: 'log1', cleaned_text: null });
    useTaskDetailStore.setState({ logEntries: [entry] });

    useTaskDetailStore.getState().handleTranscriptAnalyzed({
      taskId: 't1',
      entryId: 'log1',
      cleaned_text: 'Cleaned up text',
    });

    expect(useTaskDetailStore.getState().logEntries.find((e) => e.id === 'log1')?.cleaned_text).toBe('Cleaned up text');
  });

  it('handleTranscriptAnalyzed does not affect other entries', () => {
    const entry1 = makeLogEntry({ id: 'log1', cleaned_text: null });
    const entry2 = makeLogEntry({ id: 'log2', cleaned_text: 'already clean' });
    useTaskDetailStore.setState({ logEntries: [entry1, entry2] });

    useTaskDetailStore.getState().handleTranscriptAnalyzed({
      taskId: 't1',
      entryId: 'log1',
      cleaned_text: 'New clean',
    });

    expect(useTaskDetailStore.getState().logEntries.find((e) => e.id === 'log2')?.cleaned_text).toBe('already clean');
  });
});
