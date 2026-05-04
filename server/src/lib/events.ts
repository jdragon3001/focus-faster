import { EventEmitter } from 'node:events';

/**
 * Server-side event bus for real-time push notifications.
 *
 * Routes call emitEvent() after mutations.
 * The SSE endpoint subscribes to events for a given user and streams them to the client.
 *
 * Event types mirror the IPC broadcasts from the Electron app:
 * - task-created, task-updated, task-deleted
 * - substep-created, substep-updated, substep-deleted
 * - session-started, session-ended, session-summary
 * - log-entry-created, log-entry-updated
 * - group-created, group-updated, group-deleted
 * - transcript-analyzed (Claude analysis complete)
 * - completion-suggestion (low-confidence substep completion)
 * - substep-suggestions (Claude-suggested substeps)
 */

const emitter = new EventEmitter();
emitter.setMaxListeners(100); // Support many concurrent SSE connections

export type EventType =
  | 'task-created' | 'task-updated' | 'task-deleted'
  | 'substep-created' | 'substep-updated' | 'substep-deleted'
  | 'session-started' | 'session-ended' | 'session-summary'
  | 'log-entry-created' | 'log-entry-updated' | 'log-entry-deleted'
  | 'group-created' | 'group-updated' | 'group-deleted'
  | 'transcript-analyzed'
  | 'completion-suggestion'
  | 'substep-suggestions'
  | 'task-mismatch'
  | 'possible-duplicate'
  | 'voice-command-result'
  | 'voice-command-error';

export function emitEvent(userId: string, type: EventType, data: unknown): void {
  emitter.emit(`user:${userId}`, { type, data, timestamp: Date.now() });
}

export function onUserEvent(
  userId: string,
  handler: (event: { type: EventType; data: unknown; timestamp: number }) => void,
): () => void {
  const channel = `user:${userId}`;
  emitter.on(channel, handler);
  return () => emitter.off(channel, handler);
}
