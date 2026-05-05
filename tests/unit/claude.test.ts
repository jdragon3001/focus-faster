import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Hoist the mock so it's available in the mock factory
const { mockCreate } = vi.hoisted(() => ({
  mockCreate: vi.fn(),
}));

vi.mock('@anthropic-ai/sdk', () => ({
  default: class MockAnthropic {
    messages = { create: mockCreate };
  },
}));

import { analyzeTranscript, parseNewTaskTranscript, generateSessionSummary, generatePeriodSummary } from '../../electron/claude';

const baseAnalyze = {
  taskId: 'task-1',
  taskTitle: 'Test',
  substeps: [],
  recentLogs: [],
  candidateTasks: [],
  rawTranscript: 'Did some work',
};

describe('analyzeTranscript', () => {
  beforeEach(() => {
    process.env.ANTHROPIC_API_KEY = 'test-key';
    mockCreate.mockReset();
  });

  afterEach(() => {
    delete process.env.ANTHROPIC_API_KEY;
  });

  it('returns null when API key is missing', async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const result = await analyzeTranscript({ ...baseAnalyze });
    expect(result).toBeNull();
  });

  it('parses valid unified response', async () => {
    mockCreate.mockResolvedValue({
      content: [{
        type: 'text',
        text: JSON.stringify({
          cleaned_text: 'Implemented the login form',
          task_match: { fits_current_task: true, confidence: 0.92, suggested_task_id: null },
          completed_substeps: [{ id: 'sub-1', confidence: 0.88 }],
          new_done_items: ['Added form validation'],
          new_todo_items: ['Add error handling'],
        }),
      }],
    });

    const result = await analyzeTranscript({
      ...baseAnalyze,
      taskTitle: 'Build login page',
      substeps: [{ id: 'sub-1', text: 'Create form', completed: false }],
      rawTranscript: 'I built the login form today',
    });

    expect(result).toEqual({
      cleaned_text: 'Implemented the login form',
      task_match: { fits_current_task: true, confidence: 0.92, suggested_task_id: null },
      completed_substeps: [{ id: 'sub-1', confidence: 0.88 }],
      new_done_items: ['Added form validation'],
      new_todo_items: ['Add error handling'],
    });
  });

  it('falls back gracefully on malformed response fields', async () => {
    mockCreate.mockResolvedValue({
      content: [{
        type: 'text',
        text: JSON.stringify({
          cleaned_text: 42,
          task_match: 'whatever',
          completed_substeps: 'none',
          new_done_items: null,
          new_todo_items: null,
        }),
      }],
    });

    const result = await analyzeTranscript({ ...baseAnalyze, rawTranscript: 'Did work' });

    expect(result?.cleaned_text).toBe('Did work');
    expect(result?.task_match.fits_current_task).toBe(true);
    expect(result?.task_match.confidence).toBe(0.5);
    expect(result?.completed_substeps).toEqual([]);
    expect(result?.new_done_items).toEqual([]);
    expect(result?.new_todo_items).toEqual([]);
  });

  it('filters invalid items from completed_substeps', async () => {
    mockCreate.mockResolvedValue({
      content: [{
        type: 'text',
        text: JSON.stringify({
          cleaned_text: 'Work done',
          task_match: { fits_current_task: true, confidence: 0.8, suggested_task_id: null },
          completed_substeps: [
            { id: 'valid', confidence: 0.9 },
            { id: 123, confidence: 0.9 },
            { confidence: 0.9 },
            null,
          ],
          new_done_items: [],
          new_todo_items: [],
        }),
      }],
    });

    const result = await analyzeTranscript({ ...baseAnalyze, rawTranscript: 'Work done' });

    expect(result?.completed_substeps).toHaveLength(1);
    expect(result?.completed_substeps[0].id).toBe('valid');
  });

  it('surfaces a wrong-task suggestion', async () => {
    mockCreate.mockResolvedValue({
      content: [{
        type: 'text',
        text: JSON.stringify({
          cleaned_text: 'Worked on taxes',
          task_match: { fits_current_task: false, confidence: 0.9, suggested_task_id: 'other-task' },
          completed_substeps: [],
          new_done_items: [],
          new_todo_items: [],
        }),
      }],
    });

    const result = await analyzeTranscript({
      ...baseAnalyze,
      candidateTasks: [{ id: 'other-task', title: 'Do taxes' }],
      rawTranscript: 'I just downloaded my bank statements for taxes',
    });

    expect(result?.task_match.fits_current_task).toBe(false);
    expect(result?.task_match.suggested_task_id).toBe('other-task');
    expect(result?.task_match.confidence).toBeCloseTo(0.9);
  });

  it('returns null on API error', async () => {
    mockCreate.mockRejectedValue(new Error('API timeout'));
    const result = await analyzeTranscript({ ...baseAnalyze, rawTranscript: 'Work' });
    expect(result).toBeNull();
  });
});

describe('parseNewTaskTranscript', () => {
  beforeEach(() => {
    process.env.ANTHROPIC_API_KEY = 'test-key';
    mockCreate.mockReset();
  });

  afterEach(() => {
    delete process.env.ANTHROPIC_API_KEY;
  });

  it('returns null when API key is missing', async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const result = await parseNewTaskTranscript('Build a login page');
    expect(result).toBeNull();
  });

  it('parses task with substeps and no duplicate', async () => {
    mockCreate.mockResolvedValue({
      content: [{
        type: 'text',
        text: JSON.stringify({
          title: 'Complete F420 homework',
          substeps: ['Finish the reading', 'Write the essay', 'Submit assignment'],
          possible_duplicate_of: null,
        }),
      }],
    });

    const result = await parseNewTaskTranscript(
      "I'm doing homework for F420, I need to finish the reading, write the essay, and submit it",
    );

    expect(result?.title).toBe('Complete F420 homework');
    expect(result?.substeps).toEqual(['Finish the reading', 'Write the essay', 'Submit assignment']);
    expect(result?.possible_duplicate_of).toBeNull();
  });

  it('detects a possible duplicate', async () => {
    mockCreate.mockResolvedValue({
      content: [{
        type: 'text',
        text: JSON.stringify({
          title: 'Do taxes',
          substeps: [],
          possible_duplicate_of: { id: 'task-existing', confidence: 0.9 },
        }),
      }],
    });

    const result = await parseNewTaskTranscript(
      'I need to do my taxes',
      [{ id: 'task-existing', title: 'Do taxes' }],
    );

    expect(result?.possible_duplicate_of).toEqual({ id: 'task-existing', confidence: 0.9 });
  });

  it('parses task with no substeps', async () => {
    mockCreate.mockResolvedValue({
      content: [{
        type: 'text',
        text: JSON.stringify({ title: 'Write tests', substeps: [], possible_duplicate_of: null }),
      }],
    });

    const result = await parseNewTaskTranscript("I'm writing tests");
    expect(result?.title).toBe('Write tests');
    expect(result?.substeps).toEqual([]);
  });

  it('caps substeps at 5', async () => {
    mockCreate.mockResolvedValue({
      content: [{
        type: 'text',
        text: JSON.stringify({
          title: 'Big task',
          substeps: ['1', '2', '3', '4', '5', '6', '7'],
          possible_duplicate_of: null,
        }),
      }],
    });

    const result = await parseNewTaskTranscript('Big task with many steps');
    expect(result?.substeps).toHaveLength(5);
  });

  it('falls back title to truncated transcript on invalid response', async () => {
    mockCreate.mockResolvedValue({
      content: [{
        type: 'text',
        text: JSON.stringify({ title: 12345, substeps: [], possible_duplicate_of: null }),
      }],
    });

    const result = await parseNewTaskTranscript('Build a thing');
    expect(result?.title).toBe('Build a thing');
  });
});

describe('generateSessionSummary', () => {
  beforeEach(() => {
    process.env.ANTHROPIC_API_KEY = 'test-key';
    mockCreate.mockReset();
  });

  afterEach(() => {
    delete process.env.ANTHROPIC_API_KEY;
  });

  it('returns null when API key is missing', async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const result = await generateSessionSummary({
      taskTitle: 'Test',
      substeps: [],
      sessionLogs: [],
    });
    expect(result).toBeNull();
  });

  it('returns summary text', async () => {
    mockCreate.mockResolvedValue({
      content: [{
        type: 'text',
        text: 'Completed the login form and started on validation. Error handling is still pending.',
      }],
    });

    const result = await generateSessionSummary({
      taskTitle: 'Build login',
      substeps: [{ text: 'Create form', completed: true }],
      sessionLogs: [{ text: 'Built the form', created_at: '2026-01-01T00:00:00Z' }],
    });

    expect(result).toBe('Completed the login form and started on validation. Error handling is still pending.');
  });

  it('returns null on empty response', async () => {
    mockCreate.mockResolvedValue({
      content: [{ type: 'text', text: '   ' }],
    });

    const result = await generateSessionSummary({
      taskTitle: 'Test',
      substeps: [],
      sessionLogs: [],
    });

    expect(result).toBeNull();
  });

  it('returns null on API error', async () => {
    mockCreate.mockRejectedValue(new Error('Rate limited'));

    const result = await generateSessionSummary({
      taskTitle: 'Test',
      substeps: [],
      sessionLogs: [],
    });

    expect(result).toBeNull();
  });
});

describe('generatePeriodSummary', () => {
  beforeEach(() => {
    process.env.ANTHROPIC_API_KEY = 'test-key';
    mockCreate.mockReset();
  });

  afterEach(() => {
    delete process.env.ANTHROPIC_API_KEY;
  });

  it('returns null when API key is missing', async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const result = await generatePeriodSummary({
      startDate: '2026-01-01',
      endDate: '2026-01-02',
      tasksByGroup: [{ groupName: 'Work', tasks: [{ title: 'Test', description: null, logTexts: [] }] }],
    });
    expect(result).toBeNull();
  });

  it('returns null when no tasks', async () => {
    const result = await generatePeriodSummary({
      startDate: '2026-01-01',
      endDate: '2026-01-02',
      tasksByGroup: [],
    });
    expect(result).toBeNull();
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('returns summary text', async () => {
    mockCreate.mockResolvedValue({
      content: [{
        type: 'text',
        text: 'Set up the CI pipeline and fixed three authentication bugs across the Time Tracer project.',
      }],
    });

    const result = await generatePeriodSummary({
      startDate: '2026-01-01',
      endDate: '2026-01-02',
      tasksByGroup: [{
        groupName: 'Time Tracer',
        tasks: [
          { title: 'Set up CI', description: 'Configured GitHub Actions', logTexts: ['Created workflow file'] },
          { title: 'Fix auth bugs', description: null, logTexts: ['Fixed token refresh', 'Fixed session expiry'] },
        ],
      }],
    });

    expect(result).toBe('Set up the CI pipeline and fixed three authentication bugs across the Time Tracer project.');
  });

  it('includes description and logs in the prompt', async () => {
    mockCreate.mockResolvedValue({ content: [{ type: 'text', text: 'Summary' }] });

    await generatePeriodSummary({
      startDate: '2026-01-01',
      endDate: '2026-01-02',
      tasksByGroup: [{
        groupName: 'Project A',
        tasks: [{ title: 'Task 1', description: 'Detailed context here', logTexts: ['Log entry 1'] }],
      }],
    });

    const callArgs = mockCreate.mock.calls[0][0];
    const userContent = callArgs.messages[0].content;
    expect(userContent).toContain('Detailed context here');
    expect(userContent).toContain('Log entry 1');
    expect(userContent).toContain('Project A');
  });

  it('returns null on API error', async () => {
    mockCreate.mockRejectedValue(new Error('Rate limited'));
    const result = await generatePeriodSummary({
      startDate: '2026-01-01',
      endDate: '2026-01-02',
      tasksByGroup: [{ groupName: 'Work', tasks: [{ title: 'Test', description: null, logTexts: [] }] }],
    });
    expect(result).toBeNull();
  });

  it('returns null on empty response', async () => {
    mockCreate.mockResolvedValue({ content: [{ type: 'text', text: '   ' }] });
    const result = await generatePeriodSummary({
      startDate: '2026-01-01',
      endDate: '2026-01-02',
      tasksByGroup: [{ groupName: 'Work', tasks: [{ title: 'Test', description: null, logTexts: [] }] }],
    });
    expect(result).toBeNull();
  });
});
