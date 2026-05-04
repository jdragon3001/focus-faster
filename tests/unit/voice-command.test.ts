import { describe, it, expect } from 'vitest';
import { parseCommandResponse } from '../../electron/voice-command';

describe('parseCommandResponse (Electron)', () => {
  it('parses a create_task operation', () => {
    const json = JSON.stringify({
      operations: [{ op: 'create_task', title: 'Email Escobedo back', group_name: 'Logic' }],
      summary: 'Created task',
    });

    const result = parseCommandResponse(json);
    expect(result.operations).toHaveLength(1);
    expect(result.operations[0].op).toBe('create_task');
  });

  it('parses a log_update operation', () => {
    const json = JSON.stringify({
      operations: [{ op: 'log_update', task_id: 'abc', text: 'Sent the email.' }],
      summary: 'Logged update',
    });

    const result = parseCommandResponse(json);
    expect(result.operations).toHaveLength(1);
    expect(result.operations[0].op).toBe('log_update');
  });

  it('parses a complete_task operation', () => {
    const json = JSON.stringify({
      operations: [{ op: 'complete_task', task_id: 'abc' }],
      summary: 'Completed',
    });

    const result = parseCommandResponse(json);
    expect(result.operations[0]).toEqual({ op: 'complete_task', task_id: 'abc' });
  });

  it('parses a create_group with tasks', () => {
    const json = JSON.stringify({
      operations: [{ op: 'create_group', name: 'Work', tasks: ['Task A', 'Task B'] }],
      summary: 'Created group',
    });

    const result = parseCommandResponse(json);
    expect(result.operations[0].op).toBe('create_group');
    if (result.operations[0].op === 'create_group') {
      expect(result.operations[0].tasks).toHaveLength(2);
    }
  });

  it('handles invalid JSON gracefully', () => {
    const result = parseCommandResponse('{{broken');
    expect(result.operations[0].op).toBe('ambiguous');
  });

  it('handles empty operations', () => {
    const result = parseCommandResponse(JSON.stringify({ operations: [] }));
    expect(result.operations[0].op).toBe('ambiguous');
  });

  it('truncates long titles to 200 chars', () => {
    const json = JSON.stringify({
      operations: [{ op: 'create_task', title: 'x'.repeat(300) }],
      summary: 'ok',
    });
    const result = parseCommandResponse(json);
    if (result.operations[0].op === 'create_task') {
      expect(result.operations[0].title.length).toBe(200);
    }
  });

  it('limits create_group tasks to 10', () => {
    const tasks = Array.from({ length: 15 }, (_, i) => `Task ${i}`);
    const json = JSON.stringify({
      operations: [{ op: 'create_group', name: 'Big', tasks }],
      summary: 'ok',
    });
    const result = parseCommandResponse(json);
    if (result.operations[0].op === 'create_group') {
      expect(result.operations[0].tasks).toHaveLength(10);
    }
  });
});
