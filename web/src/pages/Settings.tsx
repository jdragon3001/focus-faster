import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../stores/auth';
import { useTasksStore } from '../stores/tasks';
import { useSettingsStore } from '../stores/settings';
import { useToastStore } from '../stores/toast';
import { ConfirmDialog } from '../components/ConfirmDialog';
import type { Group } from '../types';

export function Settings() {
  const { user, logout } = useAuthStore();
  const { groups, fetchGroups, createGroup, updateGroup, deleteGroup } = useTasksStore();
  const { settings, fetchSettings, updateSetting } = useSettingsStore();
  const addToast = useToastStore((s) => s.addToast);
  const navigate = useNavigate();

  const [newGroupName, setNewGroupName] = useState('');
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editGroupName, setEditGroupName] = useState('');
  const [dragGroupId, setDragGroupId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Group | null>(null);
  const [deleteCounts, setDeleteCounts] = useState<{ tasks: number; logs: number } | null>(null);
  // Which group the in-flight count belongs to, so a slow response for a group
  // the user already moved on from can't be shown next to another group's name.
  const countTargetRef = useRef<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [showDeleteAccount, setShowDeleteAccount] = useState(false);
  const [deleteAccountText, setDeleteAccountText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  const requestDeleteGroup = async (g: Group) => {
    setDeleteTarget(g);
    setDeleteCounts(null);
    countTargetRef.current = g.id;

    // Counted server-side via count+head rather than by fetching every task id
    // and passing them back in an `in.(...)` filter: PostgREST puts filters in
    // the query string, so a few hundred UUIDs is a multi-KB URL that gateways
    // reject — and that failure used to surface as "this group is empty".
    const [tasksRes, logsRes] = await Promise.all([
      supabase
        .from('tasks')
        .select('id', { count: 'exact', head: true })
        .eq('group_id', g.id),
      supabase
        .from('log_entries')
        .select('id, tasks!inner(group_id)', { count: 'exact', head: true })
        .eq('tasks.group_id', g.id),
    ]);

    if (countTargetRef.current !== g.id) return;

    // Never fall back to zero. A failed count rendering as "this group is empty"
    // invites the user to confirm an irreversible cascade delete believing there
    // is nothing to lose.
    if (tasksRes.error || logsRes.error) {
      setDeleteTarget(null);
      setDeleteCounts(null);
      addToast("Couldn't check what's in this group. Please try again.", 'error');
      return;
    }

    setDeleteCounts({ tasks: tasksRes.count ?? 0, logs: logsRes.count ?? 0 });
  };

  const confirmDeleteGroup = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    await deleteGroup(deleteTarget.id);
    setDeleting(false);
    setDeleteTarget(null);
    setDeleteCounts(null);
    countTargetRef.current = null;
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

  const handleDeleteAccount = async () => {
    if (deleteAccountText.trim().toUpperCase() !== 'DELETE') return;
    setDeletingAccount(true);
    const { data, error } = await supabase.functions.invoke<{ success: boolean; error?: string }>(
      'delete-account',
    );
    setDeletingAccount(false);

    if (error || !data?.success) {
      addToast(data?.error ?? 'Could not delete your account. Please try again.', 'error');
      return;
    }

    await logout();
    navigate('/', { replace: true });
  };

  const handleResetSettings = async () => {
    const { data: { user: authUser } } = await supabase.auth.getUser();
    if (authUser) {
      await supabase.from('user_settings').upsert({ user_id: authUser.id, settings: {} });
    }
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
          onClick={() => navigate('/app')}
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
                  className="accent-accent-blue"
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
          <div className="space-y-1">
            {groups.filter((g) => !g.is_default).map((g) => (
              <div
                key={g.id}
                draggable={editingGroupId !== g.id}
                onDragStart={() => setDragGroupId(g.id)}
                onDragEnd={() => setDragGroupId(null)}
                onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }}
                onDrop={async () => {
                  if (!dragGroupId || dragGroupId === g.id) return;
                  const nonDefault = groups.filter((gr) => !gr.is_default);
                  const fromIdx = nonDefault.findIndex((gr) => gr.id === dragGroupId);
                  const toIdx = nonDefault.findIndex((gr) => gr.id === g.id);
                  if (fromIdx < 0 || toIdx < 0) return;
                  const reordered = [...nonDefault];
                  const [moved] = reordered.splice(fromIdx, 1);
                  reordered.splice(toIdx, 0, moved);
                  for (let i = 0; i < reordered.length; i++) {
                    if (reordered[i].sort_order !== i + 1) {
                      await updateGroup(reordered[i].id, { sort_order: i + 1 });
                    }
                  }
                  await fetchGroups();
                  setDragGroupId(null);
                }}
                className={`flex items-center gap-2 group/group rounded-md px-2 py-1.5 transition-colors ${
                  dragGroupId === g.id ? 'opacity-40' : dragGroupId ? 'hover:bg-slate-100 dark:hover:bg-white/5' : ''
                }`}
              >
                <span className="flex-shrink-0 cursor-grab active:cursor-grabbing text-slate-400 dark:text-slate-600 hover:text-slate-600 dark:hover:text-slate-400 transition-colors" title="Drag to reorder">
                  <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="currentColor">
                    <circle cx="5" cy="3" r="1.2" /><circle cx="11" cy="3" r="1.2" />
                    <circle cx="5" cy="8" r="1.2" /><circle cx="11" cy="8" r="1.2" />
                    <circle cx="5" cy="13" r="1.2" /><circle cx="11" cy="13" r="1.2" />
                  </svg>
                </span>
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
                  <span className="flex-1 text-sm text-slate-700 dark:text-slate-300">{g.name}</span>
                )}
                <button
                  onClick={() => startEditGroup(g.id, g.name)}
                  className="md:opacity-0 md:group-hover/group:opacity-100 text-slate-400 hover:text-accent-blue text-xs transition-opacity"
                  title="Rename"
                >
                  <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                  </svg>
                </button>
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
              className="w-full bg-transparent border border-dashed border-slate-300 dark:border-white/10 text-slate-700 dark:text-slate-300 placeholder:text-slate-400 dark:placeholder:text-slate-600 rounded-md px-2.5 py-1.5 text-xs outline-none focus:border-accent-blue/50 transition-colors"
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
                  className="mt-0.5 accent-accent-blue"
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
            <button
              onClick={() => { setDeleteAccountText(''); setShowDeleteAccount(true); }}
              className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-medium transition-colors"
            >
              Delete Account
            </button>
          </div>
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            Deleting your account permanently removes your tasks, sub-steps and voice log
            entries. This cannot be undone.
          </p>
        </section>
      </div>

      {showDeleteAccount && (
        <ConfirmDialog
          title="Delete your account?"
          confirmLabel="Delete Account"
          busy={deletingAccount}
          message={
            <>
              <p className="mb-3">
                This permanently deletes your account, tasks, sub-steps and voice log
                entries. This cannot be undone.
              </p>
              <label htmlFor="delete-account-confirm" className="block mb-1">
                Type <span className="font-semibold">DELETE</span> to confirm:
              </label>
              <input
                id="delete-account-confirm"
                type="text"
                value={deleteAccountText}
                onChange={(e) => setDeleteAccountText(e.target.value)}
                autoComplete="off"
                className="w-full bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-md px-2 py-1.5 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-red-500"
              />
            </>
          }
          onConfirm={handleDeleteAccount}
          onCancel={() => { setShowDeleteAccount(false); setDeleteAccountText(''); }}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={`Delete "${deleteTarget.name}"?`}
          busy={deleting || deleteCounts === null}
          message={
            deleteCounts === null ? (
              <>Loading&hellip;</>
            ) : deleteCounts.tasks === 0 ? (
              <>This group is empty. It will be permanently deleted.</>
            ) : (
              <>
                This permanently deletes{' '}
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {deleteCounts.tasks} task{deleteCounts.tasks === 1 ? '' : 's'}
                </span>
                {deleteCounts.logs > 0 && (
                  <>
                    {' '}and{' '}
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {deleteCounts.logs} voice log entr{deleteCounts.logs === 1 ? 'y' : 'ies'}
                    </span>
                  </>
                )}
                . This cannot be undone.
              </>
            )
          }
          onConfirm={confirmDeleteGroup}
          onCancel={() => { setDeleteTarget(null); countTargetRef.current = null; }}
        />
      )}
    </div>
  );
}
