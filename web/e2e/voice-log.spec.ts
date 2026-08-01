import { test, expect } from '@playwright/test';
import { mockSupabase } from './fixtures/supabase-mock';
import { makeGroup, makeTask } from './fixtures/data';
import { DashboardPage } from './pages/dashboard-page';

test.describe('Voice logging', () => {
  test('record, stop, transcribe, and the entry appears in the timeline', async ({ page, baseURL }) => {

    const group = makeGroup();
    const task = makeTask({ title: 'Task to log against' }, group.id);
    await mockSupabase(page, {
      data: { groups: [group], tasks: [task] },
      micPermission: 'granted',
      functionResponses: {
        'voice-command': {
          transcript: 'Reviewed the pull request',
          actions: [{ action: 'log_update', task_id: task.id, text: 'Reviewed the pull request' }],
          summary: 'Logged update',
        },
      },
    });
    await page.context().grantPermissions(['microphone'], { origin: baseURL });

    const dashboard = new DashboardPage(page);
    await dashboard.goto();
    await dashboard.selectTask('Task to log against');

    // The empty-timeline mic is the sole button in this container; its
    // accessible name changes with recording phase, so target it structurally.
    const micButton = page.locator('div.px-4.py-8 > button').first();
    await micButton.click();

    // isRecording is set optimistically before getUserMedia resolves, so
    // "0s — tap to stop" renders while no recorder exists yet. Wait for the
    // duration to actually tick, which only happens once the MediaRecorder has
    // started and is producing chunks.
    await expect(page.getByText(/[1-9]\d*s — tap to stop/)).toBeVisible({ timeout: 15000 });

    await micButton.click();

    await expect(page.getByText('Reviewed the pull request')).toBeVisible();
  });

  test('the status pill reports a recording started elsewhere, and clicking it cancels', async ({ page, baseURL }) => {
    // Regression: the pill filtered on activeSource === 'global', so recording
    // from the log-timeline mic produced no visible feedback anywhere.
    const group = makeGroup();
    const task = makeTask({ title: 'Task to log against' }, group.id);
    await mockSupabase(page, {
      data: { groups: [group], tasks: [task] },
      micPermission: 'granted',
    });
    await page.context().grantPermissions(['microphone'], { origin: baseURL });

    const dashboard = new DashboardPage(page);
    await dashboard.goto();
    await dashboard.selectTask('Task to log against');

    await page.locator('div.px-4.py-8 > button').first().click();

    // The pill is a different element from the timeline mic that started this.
    const pill = page.getByRole('button', { name: 'Voice status, click to cancel' });
    await expect(pill).toBeVisible({ timeout: 15000 });
    await expect(pill).toContainText('Listening');

    await pill.click();

    // Cancelling has to clear the recording everywhere, not just in the pill —
    // the pill and the timeline mic used to own separate MediaRecorders, so a
    // cancel here reset the UI while leaving the microphone live.
    await expect(pill).toBeHidden();
    await expect(page.getByText(/tap to stop/)).toBeHidden();
  });
});
