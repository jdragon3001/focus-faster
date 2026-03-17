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

import { analyzeTranscript, parseNewTaskTranscript, generateSessionSummary } from '../../electron/claude';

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
    const result = await analyzeTranscript({
      taskTitle: 'Test',
      substeps: [],
      recentLogs: [],
      rawTranscript: 'Did some work',
    });
    expect(result).toBeNull();
  });

  it('parses valid API response', async () => {
    mockCreate.mockResolvedValue({
      content: [{
        type: 'text',
        text: JSON.stringify({
          cleaned_text: 'Implemented the login form',
          confidence: 0.92,
          completed_substeps: [{ id: 'sub-1', confidence: 0.88 }],
          suggested_substeps: ['Add error handling'],
        }),
      }],
    });

    const result = await analyzeTranscript({
      taskTitle: 'Build login page',
      substeps: [{ id: 'sub-1', text: 'Create form', completed: false }],
      recentLogs: [],
      rawTranscript: 'I built the login form today',
    });

    expect(result).toEqual({
      cleaned_text: 'Implemented the login form',
      confidence: 0.92,
      completed_substeps: [{ id: 'sub-1', confidence: 0.88 }],
      suggested_substeps: ['Add error handling'],
    });
  });

  it('falls back gracefully on malformed response fields', async () => {
    mockCreate.mockResolvedValue({
      content: [{
        type: 'text',
        text: JSON.stringify({
          cleaned_text: 42,
          confidence: 'high',
          completed_substeps: 'none',
          suggested_substeps: null,
        }),
      }],
    });

    const result = await analyzeTranscript({
      taskTitle: 'Test',
      substeps: [],
      recentLogs: [],
      rawTranscript: 'Did work',
    });

    expect(result?.cleaned_text).toBe('Did work');
    expect(result?.confidence).toBe(0.5);
    expect(result?.completed_substeps).toEqual([]);
    expect(result?.suggested_substeps).toEqual([]);
  });

  it('filters invalid items from completed_substeps', async () => {
    mockCreate.mockResolvedValue({
      content: [{
        type: 'text',
        text: JSON.stringify({
          cleaned_text: 'Work done',
          confidence: 0.8,
          completed_substeps: [
            { id: 'valid', confidence: 0.9 },
            { id: 123, confidence: 0.9 },
            { confidence: 0.9 },
            null,
          ],
          suggested_substeps: [],
        }),
      }],
    });

    const result = await analyzeTranscript({
      taskTitle: 'Test',
      substeps: [],
      recentLogs: [],
      rawTranscript: 'Work done',
    });

    expect(result?.completed_substeps).toHaveLength(1);
    expect(result?.completed_substeps[0].id).toBe('valid');
  });

  it('returns null on API error', async () => {
    mockCreate.mockRejectedValue(new Error('API timeout'));

    const result = await analyzeTranscript({
      taskTitle: 'Test',
      substeps: [],
      recentLogs: [],
      rawTranscript: 'Work',
    });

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

  it('parses task with substeps', async () => {
    mockCreate.mockResolvedValue({
      content: [{
        type: 'text',
        text: JSON.stringify({
          title: 'Complete F420 homework',
          substeps: ['Finish the reading', 'Write the essay', 'Submit assignment'],
        }),
      }],
    });

    const result = await parseNewTaskTranscript(
      "I'm doing homework for F420, I need to finish the reading, write the essay, and submit it"
    );

    expect(result?.title).toBe('Complete F420 homework');
    expect(result?.substeps).toEqual(['Finish the reading', 'Write the essay', 'Submit assignment']);
  });

  it('parses task with no substeps', async () => {
    mockCreate.mockResolvedValue({
      content: [{
        type: 'text',
        text: JSON.stringify({
          title: 'Write tests',
          substeps: [],
        }),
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
        text: JSON.stringify({
          title: 12345,
          substeps: [],
        }),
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
