import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SseClient } from '../../src/lib/sse';

// Helper: build a minimal ReadableStream that yields lines then closes
function makeStream(chunks: string[]) {
  const encoder = new TextEncoder();
  let idx = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (idx < chunks.length) {
        controller.enqueue(encoder.encode(chunks[idx++]));
      } else {
        controller.close();
      }
    },
  });
}

function makeResponse(body: ReadableStream<Uint8Array> | null, status = 200) {
  return {
    ok: status < 400,
    status,
    body,
  } as Response;
}

// Helper to invoke the private dispatch method for unit testing routing logic
function callDispatch(client: SseClient, eventType: string, data: string) {
  (client as unknown as { dispatch(e: string, d: string): void }).dispatch(eventType, data);
}

const mockFetch = global.fetch as ReturnType<typeof vi.fn>;

// Use real timers throughout — fake timers cause the SSE reconnect loop to trigger
// thousands of iterations and hit vitest's "assuming infinite loop" guard.
beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe('subscribe / unsubscribe', () => {
  it('registers a handler and returns an unsubscribe function', () => {
    const client = new SseClient();
    const handler = vi.fn();

    const unsub = client.subscribe('task:updated', handler);
    expect(typeof unsub).toBe('function');

    callDispatch(client, 'task:updated', JSON.stringify({ id: '1' }));
    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith({ id: '1' });
  });

  it('unsubscribed handler is no longer called', () => {
    const client = new SseClient();
    const handler = vi.fn();

    const unsub = client.subscribe('task:created', handler);
    unsub();

    callDispatch(client, 'task:created', '{}');
    expect(handler).not.toHaveBeenCalled();
  });

  it('multiple handlers for the same event all receive dispatch', () => {
    const client = new SseClient();
    const h1 = vi.fn();
    const h2 = vi.fn();

    client.subscribe('ping', h1);
    client.subscribe('ping', h2);

    callDispatch(client, 'ping', '"pong"');
    expect(h1).toHaveBeenCalledWith('pong');
    expect(h2).toHaveBeenCalledWith('pong');
  });

  it('removing one handler does not affect other handlers on the same event', () => {
    const client = new SseClient();
    const h1 = vi.fn();
    const h2 = vi.fn();
    const unsub1 = client.subscribe('evt', h1);
    client.subscribe('evt', h2);
    unsub1();

    callDispatch(client, 'evt', '"data"');
    expect(h1).not.toHaveBeenCalled();
    expect(h2).toHaveBeenCalledWith('data');
  });
});

describe('dispatch', () => {
  it('parses valid JSON data and passes it to handlers', () => {
    const client = new SseClient();
    const handler = vi.fn();
    client.subscribe('event', handler);
    callDispatch(client, 'event', '{"key":"value"}');
    expect(handler).toHaveBeenCalledWith({ key: 'value' });
  });

  it('passes raw string when data is not valid JSON', () => {
    const client = new SseClient();
    const handler = vi.fn();
    client.subscribe('raw', handler);
    callDispatch(client, 'raw', 'not-json');
    expect(handler).toHaveBeenCalledWith('not-json');
  });

  it('does not throw when no handlers are registered for an event', () => {
    const client = new SseClient();
    expect(() => callDispatch(client, 'unknown', '{}')).not.toThrow();
  });

  it('passes JSON arrays correctly', () => {
    const client = new SseClient();
    const handler = vi.fn();
    client.subscribe('list', handler);
    callDispatch(client, 'list', '[1,2,3]');
    expect(handler).toHaveBeenCalledWith([1, 2, 3]);
  });
});

describe('connect', () => {
  it('calls fetch with the token in the query string', async () => {
    const stream = makeStream([]);
    mockFetch.mockResolvedValueOnce(makeResponse(stream));

    const client = new SseClient();
    client.connect(() => 'my-token');

    // Allow the fetch promise to resolve
    await new Promise((r) => setTimeout(r, 50));

    client.disconnect();

    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('token=my-token'),
      expect.objectContaining({ headers: { Accept: 'text/event-stream' } })
    );
  });

  it('does not call fetch when getToken returns null', async () => {
    const client = new SseClient();
    client.connect(() => null);

    await new Promise((r) => setTimeout(r, 50));

    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe('disconnect', () => {
  it('aborts the active connection', async () => {
    // Simulate a long-lived stream that never closes on its own
    let externalController: ReadableStreamDefaultController<Uint8Array>;
    const neverEndingStream = new ReadableStream<Uint8Array>({
      start(controller) {
        externalController = controller;
      },
    });

    mockFetch.mockResolvedValueOnce(makeResponse(neverEndingStream));

    const client = new SseClient();
    client.connect(() => 'token');

    // Give the fetch a chance to start
    await Promise.resolve();

    const abortSpy = vi.spyOn(AbortController.prototype, 'abort');
    client.disconnect();

    expect(abortSpy).toHaveBeenCalled();
    // Cleanup the stream to avoid leaks
    externalController!.close();
  });

  it('prevents reconnection after disconnect', async () => {
    const stream = makeStream([]);
    mockFetch.mockResolvedValueOnce(makeResponse(stream));

    const client = new SseClient();
    client.connect(() => 'token');
    client.disconnect();

    // Wait a bit — no reconnect should fire after disconnect
    await new Promise((r) => setTimeout(r, 50));

    // Only the initial fetch should have been called (possibly 0 if aborted before fetch)
    expect(mockFetch.mock.calls.length).toBeLessThanOrEqual(1);
  });
});

describe('SSE message parsing', () => {
  it('dispatches events parsed from the stream', async () => {
    const ssePayload = [
      'event: task:created\n',
      'data: {"id":"t1"}\n',
      '\n',
    ];

    const stream = makeStream(ssePayload);
    mockFetch.mockResolvedValueOnce(makeResponse(stream));

    const client = new SseClient();
    const handler = vi.fn();
    client.subscribe('task:created', handler);
    client.connect(() => 'tok');

    // Give the stream read loop time to complete
    await new Promise((r) => setTimeout(r, 50));

    client.disconnect();

    expect(handler).toHaveBeenCalledWith({ id: 't1' });
  });

  it('handles SSE messages split across multiple stream chunks', async () => {
    const chunks = ['event: log:created\n', 'data: {"entry":"test"}\n\n'];
    mockFetch.mockResolvedValueOnce(makeResponse(makeStream(chunks)));

    const client = new SseClient();
    const handler = vi.fn();
    client.subscribe('log:created', handler);
    client.connect(() => 'tok');

    await new Promise((r) => setTimeout(r, 50));
    client.disconnect();

    expect(handler).toHaveBeenCalledWith({ entry: 'test' });
  });

  it('does not dispatch when there is data but no event type', async () => {
    // SSE: a data line without a preceding event: line uses the default event type (empty string)
    // Named handlers like 'task:created' should NOT be triggered
    const ssePayload = ['data: {"id":"orphan"}\n\n'];
    mockFetch.mockResolvedValueOnce(makeResponse(makeStream(ssePayload)));

    const client = new SseClient();
    const handler = vi.fn();
    client.subscribe('task:created', handler);
    client.connect(() => 'tok');

    await new Promise((r) => setTimeout(r, 50));
    client.disconnect();

    expect(handler).not.toHaveBeenCalled();
  });
});
