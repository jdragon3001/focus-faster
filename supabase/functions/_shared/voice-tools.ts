export type VoiceToolName =
  | 'create_task'
  | 'complete_task'
  | 'move_task'
  | 'rename_task'
  | 'log_update'
  | 'create_group'
  | 'rename_group'
  | 'reorder_group'
  | 'delete_group'
  | 'quick_complete'
  | 'ambiguous';

export interface VoiceToolDef {
  name: VoiceToolName;
  description: string;
  input_schema: {
    type: 'object';
    properties: Record<string, { type: string; description?: string; items?: { type: string } }>;
    required: string[];
  };
}

export const VOICE_TOOLS: VoiceToolDef[] = [
  {
    name: 'create_task',
    description: 'Create a new task or todo item.',
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short task title (2-8 words), Title Case' },
        group_name: { type: 'string', description: 'Name of the group to put it in. Omit to use default.' },
        substeps: { type: 'array', description: 'Optional sub-steps if the user listed them', items: { type: 'string' } },
      },
      required: ['title'],
    },
  },
  {
    name: 'complete_task',
    description: 'Mark a task as done/completed.',
    input_schema: {
      type: 'object',
      properties: {
        task_id: { type: 'string', description: 'ID of the task to complete (from the task list)' },
      },
      required: ['task_id'],
    },
  },
  {
    name: 'move_task',
    description: 'Move a task to a different group. Use when the user wants to reassign, move, or change the group of a task.',
    input_schema: {
      type: 'object',
      properties: {
        task_id: { type: 'string', description: 'ID of the task to move' },
        group_name: { type: 'string', description: 'Name of the destination group' },
      },
      required: ['task_id', 'group_name'],
    },
  },
  {
    name: 'rename_task',
    description: 'Rename an existing task.',
    input_schema: {
      type: 'object',
      properties: {
        task_id: { type: 'string', description: 'ID of the task to rename' },
        title: { type: 'string', description: 'New title for the task' },
      },
      required: ['task_id', 'title'],
    },
  },
  {
    name: 'log_update',
    description: 'Log a work update or progress note to a task.',
    input_schema: {
      type: 'object',
      properties: {
        task_id: { type: 'string', description: 'ID of the task to log to' },
        text: { type: 'string', description: 'Clean past-tense summary of what was done' },
      },
      required: ['task_id', 'text'],
    },
  },
  {
    name: 'create_group',
    description: 'Create a new task group or project category.',
    input_schema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Name of the group' },
        color: { type: 'string', description: 'Optional hex color like #ff6b6b' },
        tasks: { type: 'array', description: 'Optional task titles to create in the group', items: { type: 'string' } },
      },
      required: ['name'],
    },
  },
  {
    name: 'rename_group',
    description: 'Rename an existing task group.',
    input_schema: {
      type: 'object',
      properties: {
        group_name: { type: 'string', description: 'Current name of the group to rename' },
        new_name: { type: 'string', description: 'New name for the group' },
      },
      required: ['group_name', 'new_name'],
    },
  },
  {
    name: 'reorder_group',
    description: 'Move a task group to a different position in the list.',
    input_schema: {
      type: 'object',
      properties: {
        group_name: { type: 'string', description: 'Name of the group to move' },
        position: { type: 'number', description: 'New position (1-based). 1 = first.' },
      },
      required: ['group_name', 'position'],
    },
  },
  {
    name: 'delete_group',
    description: 'Delete a task group. Tasks inside will be moved to the default group.',
    input_schema: {
      type: 'object',
      properties: {
        group_name: { type: 'string', description: 'Name of the group to delete' },
      },
      required: ['group_name'],
    },
  },
  {
    name: 'quick_complete',
    description: 'Log already-finished work as a completed task. Use when the user says they just did/finished something that is not an existing task.',
    input_schema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short title for the completed work (2-8 words)' },
        description: { type: 'string', description: 'Brief past-tense detail (1-3 sentences), or omit if brief' },
        group_name: { type: 'string', description: 'Name of the group to file it under (must match an existing group)' },
      },
      required: ['title', 'group_name'],
    },
  },
  {
    name: 'ambiguous',
    description: 'Use when you cannot determine a clear action, the transcript is nonsensical, or the user retracted/cancelled what they said (e.g. "never mind", "cancel that", "don\'t record this").',
    input_schema: {
      type: 'object',
      properties: {
        message: { type: 'string', description: 'Brief explanation of why no action was taken' },
      },
      required: ['message'],
    },
  },
];

export function getToolsByName(names: VoiceToolName[]): VoiceToolDef[] {
  const nameSet = new Set(names);
  return VOICE_TOOLS.filter((t) => nameSet.has(t.name));
}
