import { describe, it, expect, beforeEach } from 'vitest';
import { useVoiceCommandStore } from '../../../src/stores/voice-command';

describe('useVoiceCommandStore', () => {
  beforeEach(() => {
    useVoiceCommandStore.setState({
      phase: 'idle',
      transcript: null,
      summary: null,
      error: null,
      commandId: null,
    });
  });

  it('starts in idle phase', () => {
    const state = useVoiceCommandStore.getState();
    expect(state.phase).toBe('idle');
    expect(state.transcript).toBeNull();
    expect(state.summary).toBeNull();
    expect(state.error).toBeNull();
    expect(state.commandId).toBeNull();
  });

  it('transitions to recording', () => {
    useVoiceCommandStore.getState().setPhase('recording');
    expect(useVoiceCommandStore.getState().phase).toBe('recording');
  });

  it('transitions to analyzing with commandId and transcript', () => {
    useVoiceCommandStore.getState().setAnalyzing('cmd-123', 'Create a new task');
    const state = useVoiceCommandStore.getState();
    expect(state.phase).toBe('analyzing');
    expect(state.commandId).toBe('cmd-123');
    expect(state.transcript).toBe('Create a new task');
  });

  it('transitions to done with summary', () => {
    useVoiceCommandStore.getState().setDone('Created task "Email Escobedo"');
    const state = useVoiceCommandStore.getState();
    expect(state.phase).toBe('done');
    expect(state.summary).toBe('Created task "Email Escobedo"');
  });

  it('transitions to error', () => {
    useVoiceCommandStore.getState().setError('Could not understand');
    const state = useVoiceCommandStore.getState();
    expect(state.phase).toBe('error');
    expect(state.error).toBe('Could not understand');
  });

  it('resets to idle', () => {
    useVoiceCommandStore.getState().setAnalyzing('cmd-123', 'test');
    useVoiceCommandStore.getState().reset();
    const state = useVoiceCommandStore.getState();
    expect(state.phase).toBe('idle');
    expect(state.transcript).toBeNull();
    expect(state.commandId).toBeNull();
  });

  it('handleCommandResult updates state when commandId matches', () => {
    useVoiceCommandStore.getState().setAnalyzing('cmd-123', 'test');
    useVoiceCommandStore.getState().handleCommandResult({
      commandId: 'cmd-123',
      summary: 'Done!',
    });
    const state = useVoiceCommandStore.getState();
    expect(state.phase).toBe('done');
    expect(state.summary).toBe('Done!');
  });

  it('handleCommandResult updates state when in analyzing phase (even if commandId differs)', () => {
    useVoiceCommandStore.getState().setAnalyzing('cmd-123', 'test');
    useVoiceCommandStore.getState().handleCommandResult({
      commandId: 'cmd-different',
      summary: 'Done!',
    });
    expect(useVoiceCommandStore.getState().phase).toBe('done');
  });

  it('handleCommandResult ignores when not in analyzing phase', () => {
    useVoiceCommandStore.getState().setPhase('idle');
    useVoiceCommandStore.getState().handleCommandResult({
      commandId: 'cmd-123',
      summary: 'Done!',
    });
    expect(useVoiceCommandStore.getState().phase).toBe('idle');
  });

  it('handleCommandError updates state when in analyzing phase', () => {
    useVoiceCommandStore.getState().setAnalyzing('cmd-123', 'test');
    useVoiceCommandStore.getState().handleCommandError({
      commandId: 'cmd-123',
      message: 'Ambiguous command',
    });
    const state = useVoiceCommandStore.getState();
    expect(state.phase).toBe('error');
    expect(state.error).toBe('Ambiguous command');
  });

  it('handleCommandError ignores when not in analyzing phase', () => {
    useVoiceCommandStore.getState().setPhase('idle');
    useVoiceCommandStore.getState().handleCommandError({
      commandId: 'cmd-123',
      message: 'Error',
    });
    expect(useVoiceCommandStore.getState().phase).toBe('idle');
  });
});
