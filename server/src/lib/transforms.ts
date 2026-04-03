import type { SubStep, Group } from '../types.js';

export interface TransformedSubStep extends Omit<SubStep, 'completed'> {
  completed: boolean;
}

export interface TransformedGroup extends Omit<Group, 'is_default'> {
  is_default: boolean;
}

export function transformSubstep(row: SubStep): TransformedSubStep {
  return {
    ...row,
    completed: row.completed === 1,
  };
}

export function transformGroup(row: Group): TransformedGroup {
  return {
    ...row,
    is_default: row.is_default === 1,
  };
}
