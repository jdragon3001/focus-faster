type EventHandler = (data: unknown) => void;
type RefreshFn = () => Promise<boolean>;

export class SseClient {
  private controller: AbortController | null = null;
  private handlers = new Map<string, Set<EventHandler>>();
  private reconnectDelay = 1000;
  private maxReconnectDelay = 30000;
  private shouldReconnect = false;
  private refreshFn: RefreshFn | null = null;

  subscribe(eventType: string, handler: EventHandler): () => void {
    const handlers = this.handlers.get(eventType) ?? new Set();
    handlers.add(handler);
    this.handlers.set(eventType, handlers);

    return () => {
      handlers.delete(handler);
      if (handlers.size === 0) this.handlers.delete(eventType);
    };
  }

  /**
   * @param getToken  Returns the current access token from storage.
   * @param refresh   Optional async function that refreshes the token and
   *                  returns true on success. When provided, a 401 SSE
   *                  response will trigger one refresh attempt before the
   *                  reconnect backoff loop kicks in.
   */
  connect(getToken: () => string | null, refresh?: RefreshFn): void {
    this.shouldReconnect = true;
    this.reconnectDelay = 1000;
    this.refreshFn = refresh ?? null;
    this.startConnection(getToken);
  }

  disconnect(): void {
    this.shouldReconnect = false;
    this.controller?.abort();
    this.controller = null;
    this.refreshFn = null;
  }

  private async startConnection(getToken: () => string | null): Promise<void> {
    if (this.controller) {
      this.controller.abort();
    }

    this.controller = new AbortController();
    const token = getToken();
    if (!token) return;

    try {
      let res = await fetch('/events/stream', {
        signal: this.controller.signal,
        headers: {
          'Accept': 'text/event-stream',
          'Authorization': `Bearer ${token}`,
        },
      });

      if (res.status === 401 && this.refreshFn) {
        const refreshed = await this.refreshFn();
        if (refreshed) {
          const newToken = getToken();
          if (newToken) {
            res = await fetch('/events/stream', {
              signal: this.controller.signal,
              headers: {
                'Accept': 'text/event-stream',
                'Authorization': `Bearer ${newToken}`,
              },
            });
          }
        }
      }

      if (!res.ok || !res.body) {
        throw new Error(`SSE connection failed: ${res.status}`);
      }

      this.reconnectDelay = 1000; // Reset on successful connection
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let currentEvent = '';
      let currentData = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          // Strip trailing \r to handle both \r\n and \n line endings
          const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
          if (line.startsWith('event: ')) {
            currentEvent = line.slice(7);
          } else if (line.startsWith('data: ')) {
            currentData = line.slice(6);
          } else if (line === '') {
            if (currentEvent) {
              this.dispatch(currentEvent, currentData);
            }
            currentEvent = '';
            currentData = '';
          }
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
    }

    // Reconnect with exponential backoff
    if (this.shouldReconnect) {
      await new Promise((r) => setTimeout(r, this.reconnectDelay));
      this.reconnectDelay = Math.min(this.reconnectDelay * 2, this.maxReconnectDelay);
      this.startConnection(getToken);
    }
  }

  private dispatch(eventType: string, data: string): void {
    const handlers = this.handlers.get(eventType);
    if (!handlers) return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      parsed = data;
    }

    for (const handler of handlers) {
      handler(parsed);
    }
  }
}

export const sseClient = new SseClient();
