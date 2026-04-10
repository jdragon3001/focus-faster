import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { useAuthStore } from '../stores/auth';
import { useTasksStore } from '../stores/tasks';
import { useSettingsStore } from '../stores/settings';
import type { Group, Task } from '../types';

export function Settings() {
  const { user, logout } = useAuthStore();
  const { groups, createGroup, updateGroup, deleteGroup } = useTasksStore();
  const { settings, fetchSettings, updateSetting } = useSettingsStore();
  const navigate = useNavigate();

  const [newGroupName, setNewGroupName] = useState('');
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editGroupName, setEditGroupName] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Group | null>(null);
  const [deleteCount, setDeleteCount] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);

  const requestDeleteGroup = async (g: Group) => {
    setDeleteTarget(g);
    setDeleteCount(null);
    // Fetch count of tasks in this group (active + completed)
    const [activeRes, doneRes] = await Promise.all([
      api.get<Task[]>(`/tasks?group_id=${g.id}&status=active&limit=1`),
      api.get<Task[]>(`/tasks?group_id=${g.id}&status=completed&limit=1`),
    ]);
    const active = (activeRes as { meta?: { total?: number } }).meta?.total ?? 0;
    const done = (doneRes as { meta?: { total?: number } }).meta?.total ?? 0;
    setDeleteCount(active + done);
  };

  const confirmDeleteGroup = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    await deleteGroup(deleteTarget.id);
    setDeleting(false);
    setDeleteTarget(null);
    setDeleteCount(null);
  };

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const taskCompletionBehavior = (settings.taskCompletionBehavior as string) || 'completed';
  const currentTheme = (settings.theme as string) || 'dark';

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const handleResetSettings = async () => {
    await api.post('/settings/reset');
    fetchSettings();
  };

  const handleCreateGroup = async () => {
    const name = newGroupName.trim();
    if (!name) return;
    await createGroup(name);
    setNewGroupName('');
  };

  const startEditGroup = (id: string, name: string) => {
    setEditingGroupId(id);
    setEditGroupName(name);
  };

  const saveGroupEdit = async (id: string) => {
    const name = editGroupName.trim();
    if (name) await updateGroup(id, { name });
    setEditingGroupId(null);
  };

  return (
    <div className="h-screen flex flex-col bg-slate-50 dark:bg-slate-900">
      <div className="px-6 pt-5 pb-4 border-b border-slate-200 dark:border-white/5 flex items-center justify-between bg-white dark:bg-slate-900">
        <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">Settings</h1>
        <button
          onClick={() => navigate('/')}
          className="text-sm text-text-secondary hover:text-text-primary transition-colors"
        >
          Back
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 md:px-6 py-6 space-y-4 max-w-lg mx-auto w-full">
        {/* Appearance */}
        <section className="bg-white dark:bg-slate-800/50 rounded-lg border border-slate-200 dark:border-white/5 p-4">
          <h2 className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-500 font-medium mb-3">Appearance</h2>
          <div className="flex gap-4">
            {([
              { value: 'dark', label: 'Dark' },
              { value: 'light', label: 'Light' },
            ] as const).map((option) => (
              <label key={option.value} className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="theme"
                  checked={currentTheme === option.value}
                  onChange={() => updateSetting('theme', option.value)}
                  className="accent-accent-purple"
                />
                <span className="text-sm text-slate-700 dark:text-slate-300">{option.label}</span>
              </label>
            ))}
          </div>
        </section>

        {/* Account */}
        <section className="bg-white dark:bg-slate-800/50 rounded-lg border border-slate-200 dark:border-white/5 p-4">
          <h2 className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-500 font-medium mb-3">Account</h2>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm text-text-secondary">Email</span>
              <span className="text-sm text-slate-700 dark:text-slate-300">{user?.email}</span>
            </div>
            {user?.displayName && (
              <div className="flex items-center justify-between">
                <span className="text-sm text-text-secondary">Name</span>
                <span className="text-sm text-slate-700 dark:text-slate-300">{user.displayName}</span>
              </div>
            )}
          </div>
        </section>

        {/* Groups */}
        <section className="bg-white dark:bg-slate-800/50 rounded-lg border border-slate-200 dark:border-white/5 p-4">
          <h2 className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-500 font-medium mb-3">Groups</h2>
          <div className="space-y-1.5">
            {groups.filter((g) => !g.is_default).map((g) => (
              <div key={g.id} className="flex items-center gap-2 group/group">
                {editingGroupId === g.id ? (
                  <input
                    value={editGroupName}
                    onChange={(e) => setEditGroupName(e.target.value)}
                    onBlur={() => saveGroupEdit(g.id)}
                    onKeyDown={(e) => { if (e.key === 'Enter') saveGroupEdit(g.id); if (e.key === 'Escape') setEditingGroupId(null); }}
                    autoFocus
                    className="flex-1 bg-slate-100 dark:bg-slate-800/50 border border-slate-200 dark:border-white/5 text-slate-700 dark:text-slate-300 rounded-md px-2.5 py-1 text-sm outline-none"
                  />
                ) : (
                  <span
                    onClick={() => startEditGroup(g.id, g.name)}
                    className="flex-1 text-sm text-slate-700 dark:text-slate-300 cursor-text"
                  >
                    {g.name}
                  </span>
                )}
                <button
                  onClick={() => requestDeleteGroup(g)}
                  className="md:opacity-0 md:group-hover/group:opacity-100 text-slate-400 hover:text-red-400 text-xs transition-opacity"
                >
                  {'\u2715'}
                </button>
              </div>
            ))}
          </div>
          <div className="mt-2">
            <input
              type="text"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') handleCreateGroup(); }}
              placeholder="New group..."
              className="w-full bg-transparent border border-dashed border-slate-300 dark:border-white/10 text-slate-700 dark:text-slate-300 placeholder:text-slate-400 dark:placeholder:text-slate-600 rounded-md px-2.5 py-1.5 text-xs outline-none focus:border-accent-purple/50 transition-colors"
            />
          </div>
        </section>

        {/* Task Behavior */}
        <section className="bg-white dark:bg-slate-800/50 rounded-lg border border-slate-200 dark:border-white/5 p-4">
          <h2 className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-500 font-medium mb-3">Task Completion</h2>
          <div className="space-y-2">
            {([
              { value: 'completed', label: 'Move to Done', desc: 'Keep task in the Done tab for review' },
              { value: 'delete', label: 'Delete permanently', desc: 'Remove all task data on completion' },
            ] as const).map((option) => (
              <label key={option.value} className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="radio"
                  name="completionBehavior"
                  checked={taskCompletionBehavior === option.value}
                  onChange={() => updateSetting('taskCompletionBehavior', option.value)}
                  className="mt-0.5 accent-accent-purple"
                />
                <div>
                  <div className="text-sm text-slate-700 dark:text-slate-300">{option.label}</div>
                  <div className="text-[11px] text-text-muted">{option.desc}</div>
                </div>
              </label>
            ))}
          </div>
        </section>

        {/* Danger zone */}
        <section className="bg-white dark:bg-slate-800/50 rounded-lg border border-red-200 dark:border-red-900/30 p-4">
          <h2 className="text-[10px] uppercase tracking-wider text-red-400 dark:text-red-500 font-medium mb-3">Danger Zone</h2>
          <div className="flex gap-3">
            <button
              onClick={handleResetSettings}
              className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-600 dark:text-slate-300 text-sm font-medium transition-colors"
            >
              Reset Settings
            </button>
            <button
              onClick={handleLogout}
              className="px-4 py-2 rounded-lg bg-red-100 dark:bg-red-900/30 hover:bg-red-200 dark:hover:bg-red-800/40 text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 text-sm font-medium transition-colors"
            >
              Sign Out
            </button>
          </div>
        </section>
      </div>

      {/* Delete group confirmation modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4"
          onClick={() => !deleting && setDeleteTarget(null)}
        >
          <div
            className="w-full max-w-sm bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg shadow-xl p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-2">
              Delete &quot;{deleteTarget.name}&quot;?
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 mb-4">
              {deleteCount === null ? (
                <>Loading task count&hellip;</>
              ) : deleteCount === 0 ? (
                <>This group is empty. It will be permanently deleted.</>
              ) : (
                <>
                  This will permanently delete this group and{' '}
                  <span className="font-semibold text-red-500">
                    {deleteCount} task{deleteCount === 1 ? '' : 's'}
                  </span>{' '}
                  inside it. This cannot be undone.
                </>
              )}
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="px-3 py-1.5 rounded-md text-sm text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={confirmDeleteGroup}
                disabled={deleting || deleteCount === null}
                className="px-3 py-1.5 rounded-md text-sm bg-red-600 hover:bg-red-700 text-white font-medium transition-colors disabled:opacity-50"
              >
                {deleting ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
