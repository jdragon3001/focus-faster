import { describe, it, expect } from 'vitest';
import { transformSubstep, transformGroup } from '../../src/lib/transforms.js';
import type { SubStep, Group } from '../../src/types.js';

const baseSubstep: SubStep = {
  id: 'ss-1',
  task_id: 'task-1',
  text: 'Write tests',
  completed: 0,
  completed_at: null,
  order: 1000,
  created_at: '2024-01-01T00:00:00.000Z',
};

const baseGroup: Group = {
  id: 'g-1',
  user_id: 'u-1',
  name: 'Work',
  color: '#ff0000',
  order: 0,
  is_default: 0,
  created_at: '2024-01-01T00:00:00.000Z',
};

describe('transformSubstep', () => {
  it('converts completed=0 to false', () => {
    const result = transformSubstep({ ...baseSubstep, completed: 0 });
    expect(result.completed).toBe(false);
  });

  it('converts completed=1 to true', () => {
    const result = transformSubstep({ ...baseSubstep, completed: 1 });
    expect(result.completed).toBe(true);
  });

  it('preserves all other fields unchanged', () => {
    const result = transformSubstep(baseSubstep);
    expect(result.id).toBe(baseSubstep.id);
    expect(result.task_id).toBe(baseSubstep.task_id);
    expect(result.text).toBe(baseSubstep.text);
    expect(result.completed_at).toBeNull();
    expect(result.order).toBe(baseSubstep.order);
    expect(result.created_at).toBe(baseSubstep.created_at);
  });

  it('preserves completed_at when set', () => {
    const ts = '2024-06-01T12:00:00.000Z';
    const result = transformSubstep({ ...baseSubstep, completed: 1, completed_at: ts });
    expect(result.completed_at).toBe(ts);
    expect(result.completed).toBe(true);
  });

  it('does not mutate the original row', () => {
    const row: SubStep = { ...baseSubstep, completed: 0 };
    transformSubstep(row);
    expect(row.completed).toBe(0); // still a number — original untouched
  });
});

describe('transformGroup', () => {
  it('converts is_default=0 to false', () => {
    const result = transformGroup({ ...baseGroup, is_default: 0 });
    expect(result.is_default).toBe(false);
  });

  it('converts is_default=1 to true', () => {
    const result = transformGroup({ ...baseGroup, is_default: 1 });
    expect(result.is_default).toBe(true);
  });

  it('preserves all other fields unchanged', () => {
    const result = transformGroup(baseGroup);
    expect(result.id).toBe(baseGroup.id);
    expect(result.user_id).toBe(baseGroup.user_id);
    expect(result.name).toBe(baseGroup.name);
    expect(result.color).toBe(baseGroup.color);
    expect(result.order).toBe(baseGroup.order);
    expect(result.created_at).toBe(baseGroup.created_at);
  });

  it('preserves null color', () => {
    const result = transformGroup({ ...baseGroup, color: null });
    expect(result.color).toBeNull();
  });

  it('does not mutate the original row', () => {
    const row: Group = { ...baseGroup, is_default: 0 };
    transformGroup(row);
    expect(row.is_default).toBe(0);
  });
});
