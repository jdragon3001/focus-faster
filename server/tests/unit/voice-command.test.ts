import { describe, it, expect } from 'vitest';
import { parseCommandResponse, resolveGroupId, type GroupSnapshot } from '../../src/services/voice-command.js';

describe('parseCommandResponse', () => {
  it('parses a single create_task operation', () => {
    const json = JSON.stringify({
      operations: [{ op: 'create_task', title: 'Email Escobedo back', group_name: 'Logic' }],
      summary: 'Created task "Email Escobedo back" in Logic',
    });

    const result = parseCommandResponse(json);
    expect(result.operations).toHaveLength(1);
    expect(result.operations[0]).toEqual({
      op: 'create_task',
      title: 'Email Escobedo back',
      group_name: 'Logic',
      substeps: undefined,
    });
    expect(result.summary).toBe('Created task "Email Escobedo back" in Logic');
  });

  it('parses a log_update operation', () => {
    const json = JSON.stringify({
      operations: [{ op: 'log_update', task_id: 'abc-123', text: 'Emailed Escobedo back.' }],
      summary: 'Logged update to "Email Escobedo"',
    });

    const result = parseCommandResponse(json);
    expect(result.operations).toHaveLength(1);
    expect(result.operations[0]).toEqual({
      op: 'log_update',
      task_id: 'abc-123',
      text: 'Emailed Escobedo back.',
    });
  });

  it('parses a complete_task operation', () => {
    const json = JSON.stringify({
      operations: [{ op: 'complete_task', task_id: 'abc-123' }],
      summary: 'Marked "Slide deck" as done',
    });

    const result = parseCommandResponse(json);
    expect(result.operations).toHaveLength(1);
    expect(result.operations[0]).toEqual({ op: 'complete_task', task_id: 'abc-123' });
  });

  it('parses a create_group with tasks', () => {
    const json = JSON.stringify({
      operations: [{
        op: 'create_group',
        name: 'Time Tracer',
        tasks: ['Create pitch deck', 'Verify dev environment', 'Provide env variables'],
      }],
      summary: 'Created group "Time Tracer" with 3 tasks',
    });

    const result = parseCommandResponse(json);
    expect(result.operations).toHaveLength(1);
    const op = result.operations[0];
    expect(op.op).toBe('create_group');
    if (op.op === 'create_group') {
      expect(op.name).toBe('Time Tracer');
      expect(op.tasks).toHaveLength(3);
    }
  });

  it('parses an ambiguous operation', () => {
    const json = JSON.stringify({
      operations: [{ op: 'ambiguous', message: 'Could not find a matching task' }],
      summary: 'Could not process command',
    });

    const result = parseCommandResponse(json);
    expect(result.operations).toHaveLength(1);
    expect(result.operations[0]).toEqual({
      op: 'ambiguous',
      message: 'Could not find a matching task',
    });
  });

  it('parses multiple operations', () => {
    const json = JSON.stringify({
      operations: [
        { op: 'create_task', title: 'Task A' },
        { op: 'create_task', title: 'Task B' },
      ],
      summary: 'Created 2 tasks',
    });

    const result = parseCommandResponse(json);
    expect(result.operations).toHaveLength(2);
  });

  it('handles invalid JSON gracefully', () => {
    const result = parseCommandResponse('not json {{{');
    expect(result.operations).toHaveLength(1);
    expect(result.operations[0].op).toBe('ambiguous');
  });

  it('handles empty operations array', () => {
    const json = JSON.stringify({ operations: [], summary: 'Empty' });
    const result = parseCommandResponse(json);
    expect(result.operations).toHaveLength(1);
    expect(result.operations[0].op).toBe('ambiguous');
  });

  it('handles missing operations field', () => {
    const json = JSON.stringify({ summary: 'No operations' });
    const result = parseCommandResponse(json);
    expect(result.operations).toHaveLength(1);
    expect(result.operations[0].op).toBe('ambiguous');
  });

  it('skips invalid operations and keeps valid ones', () => {
    const json = JSON.stringify({
      operations: [
        { op: 'create_task', title: 'Valid task' },
        { op: 'create_task' },
        { op: 'unknown_op' },
        null,
      ],
      summary: 'Mixed',
    });

    const result = parseCommandResponse(json);
    expect(result.operations).toHaveLength(1);
    expect(result.operations[0].op).toBe('create_task');
  });

  it('truncates long titles', () => {
    const longTitle = 'A'.repeat(300);
    const json = JSON.stringify({
      operations: [{ op: 'create_task', title: longTitle }],
      summary: 'Created task',
    });

    const result = parseCommandResponse(json);
    if (result.operations[0].op === 'create_task') {
      expect(result.operations[0].title.length).toBeLessThanOrEqual(200);
    }
  });

  it('limits substeps to 5', () => {
    const json = JSON.stringify({
      operations: [{
        op: 'create_task',
        title: 'Task',
        substeps: ['1', '2', '3', '4', '5', '6', '7'],
      }],
      summary: 'Created task',
    });

    const result = parseCommandResponse(json);
    if (result.operations[0].op === 'create_task') {
      expect(result.operations[0].substeps).toHaveLength(5);
    }
  });

  it('provides default summary for missing summary', () => {
    const json = JSON.stringify({
      operations: [{ op: 'complete_task', task_id: 'x' }],
    });

    const result = parseCommandResponse(json);
    expect(result.summary).toBe('Command processed');
  });
});

describe('resolveGroupId', () => {
  const groups: GroupSnapshot[] = [
    { id: 'g1', name: 'Logic', is_default: 0 },
    { id: 'g2', name: 'Time Tracer', is_default: 0 },
    { id: 'g3', name: 'General', is_default: 1 },
  ];

  it('matches exact group name (case-insensitive)', () => {
    expect(resolveGroupId('logic', groups)).toBe('g1');
    expect(resolveGroupId('Logic', groups)).toBe('g1');
    expect(resolveGroupId('LOGIC', groups)).toBe('g1');
  });

  it('matches by substring', () => {
    expect(resolveGroupId('Time', groups)).toBe('g2');
    expect(resolveGroupId('tracer', groups)).toBe('g2');
  });

  it('returns null for no match', () => {
    expect(resolveGroupId('Nonexistent', groups)).toBeNull();
  });

  it('prefers exact match over substring', () => {
    const groupsWithOverlap: GroupSnapshot[] = [
      { id: 'g1', name: 'Work', is_default: 0 },
      { id: 'g2', name: 'Workspace', is_default: 0 },
    ];
    expect(resolveGroupId('Work', groupsWithOverlap)).toBe('g1');
  });
});
