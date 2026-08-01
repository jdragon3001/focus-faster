import type { Page, Locator } from '@playwright/test';

/**
 * Thin wrapper around the dashboard (task list + task detail) for the
 * interactions shared across several specs. Kept intentionally small —
 * anything used by only one spec stays inline in that spec.
 */
export class DashboardPage {
  constructor(private readonly page: Page) {}

  async goto() {
    await this.page.goto('/app');
  }

  task(title: string): Locator {
    // Scoped to the task-row title span: a bare page-wide text match collides
    // with the task-detail heading, which renders the same title once a task
    // is selected.
    const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return this.page.locator('span.truncate.flex-1').filter({ hasText: new RegExp(`^${escaped}$`) });
  }

  async selectTask(title: string) {
    await this.task(title).click();
  }

  async switchToTypeMode() {
    // Visible text ("Type") is the button's accessible name; "Switch to type
    // mode" is only its title/tooltip, which the accessible-name algorithm
    // ignores once there's text content.
    await this.page.getByRole('button', { name: 'Type', exact: true }).click();
  }

  async createTask(title: string) {
    await this.switchToTypeMode();
    const input = this.page.getByPlaceholder('New task...');
    await input.fill(title);
    await input.press('Enter');
  }

  activeFilter(): Locator {
    return this.page.getByRole('button', { name: 'Active', exact: true });
  }

  doneFilter(): Locator {
    return this.page.getByRole('button', { name: 'Done', exact: true });
  }

  searchInput(): Locator {
    return this.page.getByPlaceholder('Search tasks...');
  }

  loadMoreButton(): Locator {
    return this.page.getByRole('button', { name: /Load more/ });
  }

  async openTaskContextMenu(title: string) {
    await this.task(title).click({ button: 'right' });
  }

  async deleteTaskViaMenu(title: string) {
    await this.openTaskContextMenu(title);
    await this.page.getByRole('button', { name: 'Delete', exact: true }).click();
  }

  dialog(): Locator {
    return this.page.getByRole('dialog');
  }

  async confirmDestructive(confirmLabel: string | RegExp = /^Delete/) {
    await this.dialog().getByRole('button', { name: confirmLabel }).click();
  }

  async cancelDestructive() {
    await this.dialog().getByRole('button', { name: 'Cancel' }).click();
  }

  // ── Groups ──────────────────────────────────────────────────────────
  // The group switcher's accessible name is whatever group is currently
  // active ("All Tasks" or the group's own name), so a role/name locator for
  // the *toggle* button is a moving target. `div.relative > button` is the
  // toggle's only direct-child button in the DOM (the dropdown panel is a
  // sibling <div>, and its own buttons are nested inside that, not direct
  // children) — stable regardless of which label is currently showing.
  groupMenuToggle(): Locator {
    return this.page.locator('div.relative > button').first();
  }

  async openGroupMenu() {
    await this.groupMenuToggle().click();
  }

  private groupMenuPanel(): Locator {
    return this.page.locator('div.absolute.top-full');
  }

  async selectGroup(name: string) {
    await this.openGroupMenu();
    await this.groupMenuPanel().getByRole('button', { name, exact: true }).click();
  }

  async selectAllTasks() {
    await this.openGroupMenu();
    await this.groupMenuPanel().getByRole('button', { name: 'All Tasks', exact: true }).click();
  }

  groupRow(name: string): Locator {
    // Scoped to the dropdown row (class name literally contains "group/gitem"
    // via Tailwind's group-name syntax) so the delete (×) trigger below can't
    // collide with another group's, since every row's icon shares the same
    // "Delete group" title text.
    return this.groupMenuPanel().locator('.group\\/gitem').filter({ hasText: name });
  }

  async deleteGroupViaMenu(name: string) {
    await this.openGroupMenu();
    await this.groupRow(name).getByTitle('Delete group').click();
  }

  // ── Task detail ─────────────────────────────────────────────────────
  markCompleteButton(): Locator {
    return this.page.getByRole('button', { name: 'Mark Complete' });
  }

  reopenButton(): Locator {
    return this.page.getByRole('button', { name: 'Reopen' });
  }

  substepText(text: string): Locator {
    return this.page.getByText(text, { exact: true });
  }

  substepCheckbox(text: string): Locator {
    // The checkbox is the sibling button rendered just before the substep's
    // text span, inside their shared row.
    return this.page
      .locator('.group\\/step')
      .filter({ hasText: text })
      .getByRole('button')
      .first();
  }

  async addSubstep(text: string) {
    const input = this.page.getByPlaceholder('+ Add a step...');
    await input.fill(text);
    await input.press('Enter');
  }
}
