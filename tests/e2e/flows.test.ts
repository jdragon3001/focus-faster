/**
 * E2E flow tests for the Focus Electron app.
 *
 * These tests exercise critical user journeys via IPC handlers invoked
 * directly through the main process using `app.evaluate()`. Each test
 * launches a fresh app instance so there is no shared state between cases.
 *
 * Prerequisites: run `npm run test:build` before executing these tests.
 */

import { test, expect, _electron as electron, type ElectronApplication } from '@playwright/test';
import path from 'path';
import fs from 'fs';

const mainPath = path.resolve(__dirname, '../../.vite/build/main.js');

// ---------------------------------------------------------------------------
// Helper: invoke an ipcMain.handle() channel from within app.evaluate().
// The function body is serialised and sent to the Electron main process, so
// it must be self-contained (no closures over test-scope variables).
// ---------------------------------------------------------------------------

/**
 * Call a registered ipcMain.handle channel directly from the main process.
 * `channelArgs` must be JSON-serialisable.
 */
async function invokeIpc(
  app: ElectronApplication,
  channel: string,
  ...channelArgs: unknown[]
): Promise<unknown> {
  return app.evaluate(
    async ({ ipcMain }, [ch, ...args]) => {
      const handler = (ipcMain as any)._invokeHandlers?.get(ch);
      if (!handler) throw new Error(`No handler for channel: ${ch}`);
      return handler({ sender: {} }, ...args);
    },
    [channel, ...channelArgs]
  );
}

// ---------------------------------------------------------------------------
// Shared launch helper
// ---------------------------------------------------------------------------

async function launchApp(): Promise<ElectronApplication> {
  const app = await electron.launch({
    args: [mainPath],
    env: {
      ...process.env,
      NODE_ENV: 'test',
      OPENAI_API_KEY: '',
      ANTHROPIC_API_KEY: '',
    },
  });
  // Wait for first window and give the main process time to finish wiring up
  // IPC handlers and the database.
  const win = await app.firstWindow();
  await win.waitForLoadState('domcontentloaded');
  await new Promise((r) => setTimeout(r, 1500));
  return app;
}

// ---------------------------------------------------------------------------
// Guard
// ---------------------------------------------------------------------------

test.beforeAll(() => {
  if (!fs.existsSync(mainPath)) {
    throw new Error(
      'E2E build not found at .vite/build/main.js. Run `npm run test:build` first.'
    );
  }
});

// ---------------------------------------------------------------------------
// Teardown
// ---------------------------------------------------------------------------

let app: ElectronApplication;

test.afterEach(async () => {
  if (app) {
    await app.close().catch(() => {});
  }
});

// ===========================================================================
// Task CRUD via IPC
// ===========================================================================

test('task CRUD: create, read, update, delete via IPC', async () => {
  app = await launchApp();

  // --- Create ---
  const created = (await invokeIpc(app, 'create-task', 'Write release notes')) as {
    id: string;
    title: string;
    status: string;
    created_at: string;
    ended_at: string | null;
  };

  expect(created).toBeTruthy();
  expect(created.id).toBeTruthy();
  expect(created.title).toBe('Write release notes');
  expect(created.status).toBe('active');
  expect(created.ended_at).toBeNull();

  // --- State reflects new task ---
  const stateAfterCreate = (await invokeIpc(app, 'get-state')) as {
    tasks: { id: string; title: string }[];
    currentTaskId: string | null;
  };

  const foundInState = stateAfterCreate.tasks.find((t) => t.id === created.id);
  expect(foundInState).toBeTruthy();
  expect(stateAfterCreate.currentTaskId).toBe(created.id);

  // --- get-tasks returns the task ---
  const allTasks = (await invokeIpc(app, 'get-tasks')) as { id: string }[];
  expect(allTasks.some((t) => t.id === created.id)).toBe(true);

  // --- Update title ---
  const updated = (await invokeIpc(app, 'update-task', created.id, {
    title: 'Write release notes v2',
  })) as { id: string; title: string; status: string };

  expect(updated.title).toBe('Write release notes v2');
  expect(updated.status).toBe('active');

  // --- Complete the task ---
  const completed = (await invokeIpc(app, 'update-task', created.id, {
    status: 'completed',
    ended_at: new Date().toISOString(),
  })) as { status: string; ended_at: string | null };

  expect(completed.status).toBe('completed');
  expect(completed.ended_at).not.toBeNull();

  // --- Delete ---
  await invokeIpc(app, 'delete-task', created.id);

  const tasksAfterDelete = (await invokeIpc(app, 'get-tasks')) as { id: string }[];
  expect(tasksAfterDelete.some((t) => t.id === created.id)).toBe(false);

  // State should no longer reference the deleted task
  const stateAfterDelete = (await invokeIpc(app, 'get-state')) as {
    currentTaskId: string | null;
  };
  expect(stateAfterDelete.currentTaskId).toBeNull();
});

test('task CRUD: creating a task with blank title returns null', async () => {
  app = await launchApp();

  const result = await invokeIpc(app, 'create-task', '   ');
  expect(result).toBeNull();
});

test('task CRUD: search-tasks finds by title', async () => {
  app = await launchApp();

  const task = (await invokeIpc(app, 'create-task', 'Unique title zyx987')) as { id: string };
  expect(task).toBeTruthy();

  const results = (await invokeIpc(app, 'search-tasks', 'zyx987')) as { id: string }[];
  expect(results.some((t) => t.id === task.id)).toBe(true);

  const noResults = (await invokeIpc(app, 'search-tasks', 'no_match_qqqqqq')) as unknown[];
  expect(noResults.length).toBe(0);

  await invokeIpc(app, 'delete-task', task.id);
});

// ===========================================================================
// Session lifecycle
// ===========================================================================

test('session lifecycle: start, verify active session in state, end session', async () => {
  app = await launchApp();

  // Create a task first
  const task = (await invokeIpc(app, 'create-task', 'Debug login flow')) as { id: string };

  // Start session
  const session = (await invokeIpc(app, 'start-session', task.id)) as {
    id: string;
    task_id: string;
    started_at: string;
    ended_at: string | null;
  };

  expect(session).toBeTruthy();
  expect(session.task_id).toBe(task.id);
  expect(session.started_at).toBeTruthy();
  expect(session.ended_at).toBeNull();

  // State should reflect the active session
  const stateWithSession = (await invokeIpc(app, 'get-state')) as {
    activeSession: { id: string } | null;
  };
  expect(stateWithSession.activeSession).toBeTruthy();
  expect(stateWithSession.activeSession!.id).toBe(session.id);

  // End session
  const ended = (await invokeIpc(app, 'end-session', session.id)) as {
    id: string;
    ended_at: string | null;
  };

  expect(ended.ended_at).not.toBeNull();

  // State should have cleared the active session
  const stateAfterEnd = (await invokeIpc(app, 'get-state')) as {
    activeSession: null;
  };
  expect(stateAfterEnd.activeSession).toBeNull();

  // Session persists in DB under the task
  const sessions = (await invokeIpc(app, 'get-sessions', task.id)) as {
    id: string;
    ended_at: string | null;
  }[];
  const persisted = sessions.find((s) => s.id === session.id);
  expect(persisted).toBeTruthy();
  expect(persisted!.ended_at).not.toBeNull();

  await invokeIpc(app, 'delete-task', task.id);
});

test('session lifecycle: deleting a task with active session clears state', async () => {
  app = await launchApp();

  const task = (await invokeIpc(app, 'create-task', 'Cleanup old branches')) as { id: string };
  const session = (await invokeIpc(app, 'start-session', task.id)) as { id: string };

  // Confirm the session is active
  const stateBefore = (await invokeIpc(app, 'get-state')) as {
    activeSession: { id: string } | null;
    currentTaskId: string | null;
  };
  expect(stateBefore.activeSession?.id).toBe(session.id);
  expect(stateBefore.currentTaskId).toBe(task.id);

  // Delete the task — handler should end the session and clear state
  await invokeIpc(app, 'delete-task', task.id);

  const stateAfter = (await invokeIpc(app, 'get-state')) as {
    activeSession: null;
    currentTaskId: string | null;
  };
  expect(stateAfter.activeSession).toBeNull();
  expect(stateAfter.currentTaskId).toBeNull();
});

// ===========================================================================
// Substep management
// ===========================================================================

test('substep management: create, update, reorder, complete, delete', async () => {
  app = await launchApp();

  const task = (await invokeIpc(app, 'create-task', 'Refactor auth module')) as { id: string };

  // Create two substeps
  const stepA = (await invokeIpc(app, 'create-substep', task.id, 'Extract token validator')) as {
    id: string;
    task_id: string;
    text: string;
    completed: boolean;
    order: number;
  };
  const stepB = (await invokeIpc(app, 'create-substep', task.id, 'Add unit tests')) as {
    id: string;
    order: number;
  };

  expect(stepA.task_id).toBe(task.id);
  expect(stepA.completed).toBe(false);
  expect(stepB.order).toBeGreaterThan(stepA.order);

  // get-substeps returns both in order
  const substeps = (await invokeIpc(app, 'get-substeps', task.id)) as {
    id: string;
    order: number;
  }[];
  expect(substeps.length).toBe(2);
  expect(substeps[0].id).toBe(stepA.id);
  expect(substeps[1].id).toBe(stepB.id);

  // Update text
  const updated = (await invokeIpc(app, 'update-substep', stepA.id, {
    text: 'Extract and test token validator',
  })) as { text: string };
  expect(updated.text).toBe('Extract and test token validator');

  // Reorder: move stepB before stepA
  const reordered = (await invokeIpc(app, 'reorder-substep', stepB.id, 1)) as {
    id: string;
    order: number;
  };
  expect(reordered.order).toBe(1);

  const substepsAfterReorder = (await invokeIpc(app, 'get-substeps', task.id)) as {
    id: string;
  }[];
  expect(substepsAfterReorder[0].id).toBe(stepB.id);

  // Complete stepA
  const completedStep = (await invokeIpc(app, 'update-substep', stepA.id, {
    completed: true,
    completed_at: new Date().toISOString(),
  })) as { completed: boolean; completed_at: string | null };
  expect(completedStep.completed).toBe(true);
  expect(completedStep.completed_at).not.toBeNull();

  // Delete stepB
  await invokeIpc(app, 'delete-substep', stepB.id);

  const substepsAfterDelete = (await invokeIpc(app, 'get-substeps', task.id)) as {
    id: string;
  }[];
  expect(substepsAfterDelete.length).toBe(1);
  expect(substepsAfterDelete[0].id).toBe(stepA.id);

  await invokeIpc(app, 'delete-task', task.id);
});

// ===========================================================================
// Log entries
// ===========================================================================

test('log entries: save and retrieve entries for a task session', async () => {
  app = await launchApp();

  const task = (await invokeIpc(app, 'create-task', 'Investigate API latency')) as { id: string };
  const session = (await invokeIpc(app, 'start-session', task.id)) as { id: string };

  // Save two log entries
  const entryA = (await invokeIpc(
    app,
    'save-log-entry',
    task.id,
    session.id,
    'Checked Datadog traces — p99 is 850 ms'
  )) as { id: string; transcript: string; cleaned_text: string | null };

  const entryB = (await invokeIpc(
    app,
    'save-log-entry',
    task.id,
    session.id,
    'Found slow query in user lookup'
  )) as { id: string };

  expect(entryA.transcript).toBe('Checked Datadog traces — p99 is 850 ms');
  expect(entryA.cleaned_text).toBeNull();

  // Retrieve all entries for task
  const entries = (await invokeIpc(app, 'get-log-entries', task.id)) as { id: string }[];
  expect(entries.length).toBe(2);
  const ids = entries.map((e) => e.id);
  expect(ids).toContain(entryA.id);
  expect(ids).toContain(entryB.id);

  // Update cleaned text
  const updatedEntry = (await invokeIpc(app, 'update-log-entry', entryA.id, {
    cleaned_text: 'Checked Datadog traces. p99 latency is 850 ms.',
  })) as { cleaned_text: string | null };
  expect(updatedEntry.cleaned_text).toBe('Checked Datadog traces. p99 latency is 850 ms.');

  await invokeIpc(app, 'end-session', session.id);
  await invokeIpc(app, 'delete-task', task.id);
});

// ===========================================================================
// Settings persistence
// ===========================================================================

test('settings: get-settings returns defaults on first launch', async () => {
  app = await launchApp();

  const settings = (await invokeIpc(app, 'get-settings')) as {
    taskCompletionBehavior: string;
    shortcuts: Record<string, string>;
    overlayDismiss: number;
    newTaskDismiss: number;
    hideMainOnOverlay: boolean;
  };

  expect(settings).toBeTruthy();
  expect(settings.taskCompletionBehavior).toBe('completed');
  expect(settings.shortcuts).toHaveProperty('logUpdate');
  expect(settings.shortcuts).toHaveProperty('newTask');
  expect(settings.shortcuts).toHaveProperty('viewTask');
  expect(settings.shortcuts).toHaveProperty('mainWindow');
  expect(typeof settings.overlayDismiss).toBe('number');
  expect(typeof settings.newTaskDismiss).toBe('number');
  expect(typeof settings.hideMainOnOverlay).toBe('boolean');
});

test('settings: update-settings persists changes and get-settings reflects them', async () => {
  app = await launchApp();

  const updated = (await invokeIpc(app, 'update-settings', {
    taskCompletionBehavior: 'delete',
    overlayDismiss: 5,
    hideMainOnOverlay: false,
  })) as {
    taskCompletionBehavior: string;
    overlayDismiss: number;
    hideMainOnOverlay: boolean;
  };

  expect(updated.taskCompletionBehavior).toBe('delete');
  expect(updated.overlayDismiss).toBe(5);
  expect(updated.hideMainOnOverlay).toBe(false);

  // get-settings should now return the same values
  const fetched = (await invokeIpc(app, 'get-settings')) as typeof updated;
  expect(fetched.taskCompletionBehavior).toBe('delete');
  expect(fetched.overlayDismiss).toBe(5);
  expect(fetched.hideMainOnOverlay).toBe(false);
});

test('settings: reset-settings restores defaults', async () => {
  app = await launchApp();

  // Apply a non-default setting first
  await invokeIpc(app, 'update-settings', { taskCompletionBehavior: 'delete' });

  const afterUpdate = (await invokeIpc(app, 'get-settings')) as {
    taskCompletionBehavior: string;
  };
  expect(afterUpdate.taskCompletionBehavior).toBe('delete');

  // Reset
  const reset = (await invokeIpc(app, 'reset-settings')) as { taskCompletionBehavior: string };
  expect(reset.taskCompletionBehavior).toBe('completed');

  const afterReset = (await invokeIpc(app, 'get-settings')) as { taskCompletionBehavior: string };
  expect(afterReset.taskCompletionBehavior).toBe('completed');
});

test('settings: update-settings rejects duplicate shortcuts', async () => {
  app = await launchApp();

  // Attempt to set logUpdate and newTask to the same accelerator
  const result = (await invokeIpc(app, 'update-settings', {
    shortcuts: { logUpdate: 'Alt+Z', newTask: 'Alt+Z' },
  })) as { error?: string };

  expect(result).toHaveProperty('error');
  expect(result.error).toMatch(/duplicate shortcut/i);
});

// ===========================================================================
// Overlay mode / state mutations
// ===========================================================================

test('overlay mode: set-overlay-mode updates state', async () => {
  app = await launchApp();

  // Default mode is 'hidden'
  const initial = (await invokeIpc(app, 'get-state')) as { overlayMode: string };
  expect(initial.overlayMode).toBe('hidden');

  // Switch to task mode
  await invokeIpc(app, 'set-overlay-mode', 'task');
  const taskMode = (await invokeIpc(app, 'get-state')) as { overlayMode: string };
  expect(taskMode.overlayMode).toBe('task');

  // Switch to new-task mode
  await invokeIpc(app, 'set-overlay-mode', 'new-task');
  const newTaskMode = (await invokeIpc(app, 'get-state')) as { overlayMode: string };
  expect(newTaskMode.overlayMode).toBe('new-task');

  // Hide it again
  await invokeIpc(app, 'set-overlay-mode', 'hidden');
  const hidden = (await invokeIpc(app, 'get-state')) as { overlayMode: string };
  expect(hidden.overlayMode).toBe('hidden');
});

test('overlay position: save-overlay-position persists coordinates', async () => {
  app = await launchApp();

  await invokeIpc(app, 'save-overlay-position', { x: 120, y: 80 });

  const state = (await invokeIpc(app, 'get-state')) as {
    overlayPosition: { x: number; y: number };
  };
  expect(state.overlayPosition.x).toBe(120);
  expect(state.overlayPosition.y).toBe(80);
});

test('set-current-task: switches the active task in state', async () => {
  app = await launchApp();

  const taskA = (await invokeIpc(app, 'create-task', 'Task Alpha')) as { id: string };
  const taskB = (await invokeIpc(app, 'create-task', 'Task Beta')) as { id: string };

  // create-task sets currentTaskId to the most recently created task
  const stateAfterCreate = (await invokeIpc(app, 'get-state')) as {
    currentTaskId: string | null;
  };
  expect(stateAfterCreate.currentTaskId).toBe(taskB.id);

  // Explicitly switch to taskA
  await invokeIpc(app, 'set-current-task', taskA.id);
  const stateA = (await invokeIpc(app, 'get-state')) as { currentTaskId: string | null };
  expect(stateA.currentTaskId).toBe(taskA.id);

  // Clear current task
  await invokeIpc(app, 'set-current-task', null);
  const stateNull = (await invokeIpc(app, 'get-state')) as { currentTaskId: string | null };
  expect(stateNull.currentTaskId).toBeNull();

  await invokeIpc(app, 'delete-task', taskA.id);
  await invokeIpc(app, 'delete-task', taskB.id);
});

// ===========================================================================
// Recording state
// ===========================================================================

test('set-recording: toggles isRecording in state', async () => {
  app = await launchApp();

  const initial = (await invokeIpc(app, 'get-state')) as { isRecording: boolean };
  expect(initial.isRecording).toBe(false);

  await invokeIpc(app, 'set-recording', true);
  const recording = (await invokeIpc(app, 'get-state')) as { isRecording: boolean };
  expect(recording.isRecording).toBe(true);

  await invokeIpc(app, 'set-recording', false);
  const stopped = (await invokeIpc(app, 'get-state')) as { isRecording: boolean };
  expect(stopped.isRecording).toBe(false);
});

// ===========================================================================
// submit-audio error path (no API key)
// ===========================================================================

test('submit-audio: returns structured error when OPENAI_API_KEY is empty', async () => {
  app = await launchApp();

  const task = (await invokeIpc(app, 'create-task', 'Test audio submission')) as { id: string };
  const session = (await invokeIpc(app, 'start-session', task.id)) as { id: string };

  // State needs currentTaskId + activeSession for the handler to reach the key check
  const state = (await invokeIpc(app, 'get-state')) as {
    currentTaskId: string | null;
    activeSession: { id: string } | null;
  };
  expect(state.currentTaskId).toBe(task.id);
  expect(state.activeSession?.id).toBe(session.id);

  // Submit a minimal ArrayBuffer — the handler will bail early because
  // OPENAI_API_KEY is empty (set by launchApp)
  const result = (await invokeIpc(app, 'submit-audio', new ArrayBuffer(0))) as {
    transcript: null;
    logEntry: null;
    error: string;
  };

  expect(result.transcript).toBeNull();
  expect(result.logEntry).toBeNull();
  expect(result.error).toMatch(/openai api key/i);

  await invokeIpc(app, 'end-session', session.id);
  await invokeIpc(app, 'delete-task', task.id);
});

test('submit-audio: returns error when no active task or session', async () => {
  app = await launchApp();

  // No task created — currentTaskId is null
  const result = (await invokeIpc(app, 'submit-audio', new ArrayBuffer(0))) as {
    error: string;
  };

  expect(result.error).toMatch(/no active task/i);
});

// ===========================================================================
// submit-new-task-audio error path (no API key)
// ===========================================================================

test('submit-new-task-audio: returns structured error when OPENAI_API_KEY is empty', async () => {
  app = await launchApp();

  const result = (await invokeIpc(app, 'submit-new-task-audio', new ArrayBuffer(0))) as {
    error: string;
  };

  expect(result.error).toMatch(/openai api key/i);
});

// ===========================================================================
// get-shortcut-status
// ===========================================================================

test('get-shortcut-status: returns an object (may be empty before any registration)', async () => {
  app = await launchApp();

  const status = await invokeIpc(app, 'get-shortcut-status');
  // The handler always returns the last known status — on first launch with no
  // shortcut re-registration triggered it will be an empty object, which is
  // still a valid object.
  expect(status !== null && typeof status === 'object').toBe(true);
});
