import { useState, useEffect, useCallback } from 'react';
import type { Settings as SettingsType, Group, SyncMode, AuthUser } from '../shared/types';
import { ipc } from '../lib/ipc';
import { useStore } from '../lib/store';
import { formatShortcut } from '../lib/shortcuts';

interface SettingsProps {
  onClose: () => void;
}

const DISMISS_OPTIONS: { label: string; value: 'manual' | number }[] = [
  { label: 'Stay open (manual close)', value: 'manual' },
  { label: '1.5 seconds', value: 1.5 },
  { label: '3 seconds', value: 3 },
  { label: '5 seconds', value: 5 },
  { label: '10 seconds', value: 10 },
];

const NEW_TASK_DISMISS_OPTIONS: { label: string; value: number }[] = [
  { label: '1.5 seconds', value: 1.5 },
  { label: '2.5 seconds', value: 2.5 },
  { label: '5 seconds', value: 5 },
  { label: '10 seconds', value: 10 },
];

const SHORTCUT_LABELS: { key: keyof SettingsType['shortcuts']; label: string }[] = [
  { key: 'voiceCommand', label: 'Voice Command' },
  { key: 'viewTask', label: 'View Task' },
  { key: 'mainWindow', label: 'Open Log' },
];

function ShortcutInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (val: string) => void;
}) {
  const [recording, setRecording] = useState(false);

  useEffect(() => {
    if (!recording) return;
    const handler = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape') {
        setRecording(false);
        return;
      }

      // Ignore modifier-only presses
      if (['Meta', 'Alt', 'Control', 'Shift'].includes(e.key)) return;

      // Require at least one modifier key
      if (!e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) return;

      const parts: string[] = [];
      if (e.ctrlKey) parts.push('Ctrl');
      if (e.altKey) parts.push('Alt');
      if (e.shiftKey) parts.push('Shift');
      if (e.metaKey) parts.push('CmdOrCtrl');

      // Use e.code to get the physical key — e.key produces special chars
      // when Alt is held on macOS (e.g., Alt+B → "∫")
      const code = e.code;
      let key: string;
      if (code === 'Space') key = 'Space';
      else if (code.startsWith('Key')) key = code.slice(3); // KeyA → A
      else if (code.startsWith('Digit')) key = code.slice(5); // Digit1 → 1
      else if (code === 'Minus') key = '-';
      else if (code === 'Equal') key = '=';
      else if (code === 'BracketLeft') key = '[';
      else if (code === 'BracketRight') key = ']';
      else if (code === 'Backslash') key = '\\';
      else if (code === 'Semicolon') key = ';';
      else if (code === 'Quote') key = "'";
      else if (code === 'Comma') key = ',';
      else if (code === 'Period') key = '.';
      else if (code === 'Slash') key = '/';
      else if (code === 'Backquote') key = '`';
      else if (code === 'ArrowUp') key = 'Up';
      else if (code === 'ArrowDown') key = 'Down';
      else if (code === 'ArrowLeft') key = 'Left';
      else if (code === 'ArrowRight') key = 'Right';
      else if (code === 'Enter') key = 'Enter';
      else if (code === 'Tab') key = 'Tab';
      else if (code === 'Backspace') key = 'Backspace';
      else if (code === 'Delete') key = 'Delete';
      else if (code.startsWith('F') && /^F\d+$/.test(code)) key = code; // F1-F12
      else key = e.key.length === 1 ? e.key.toUpperCase() : e.key;

      parts.push(key);
      onChange(parts.join('+'));
      setRecording(false);
    };

    document.addEventListener('keydown', handler, true);
    return () => document.removeEventListener('keydown', handler, true);
  }, [recording, onChange]);

  return (
    <button
      onClick={() => setRecording(true)}
      className={`px-3 py-1.5 rounded-md text-xs font-mono transition-colors ${
        recording
          ? 'bg-accent-blue/20 text-accent-blue border border-accent-blue/30'
          : 'bg-slate-100 text-slate-700 border border-slate-200 hover:border-slate-400 dark:bg-slate-800 dark:text-slate-300 dark:border-white/5 dark:hover:border-slate-600'
      }`}
      style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
    >
      {recording ? 'Press keys...' : formatShortcut(value)}
    </button>
  );
}

export function Settings({ onClose }: SettingsProps) {
  const [settings, setSettings] = useState<SettingsType | null>(null);
  const [keyStatus, setKeyStatus] = useState<{ openaiApiKey: string; anthropicApiKey: string } | null>(null);
  const [openaiInput, setOpenaiInput] = useState('');
  const [anthropicInput, setAnthropicInput] = useState('');
  const [keySaved, setKeySaved] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editGroupName, setEditGroupName] = useState('');
  const [dragGroupId, setDragGroupId] = useState<string | null>(null);
  const storeGroups = useStore((s) => s.groups);
  const syncMode = useStore((s) => s.syncMode);
  const syncStatus = useStore((s) => s.syncStatus);
  const authUser = useStore((s) => s.authUser);
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [showUploadPrompt, setShowUploadPrompt] = useState(false);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadPromptError, setUploadPromptError] = useState<string | null>(null);
  const [uploadResult, setUploadResult] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    const s = await ipc.getSettings();
    setSettings(s);
    const k = await ipc.getApiKeys();
    setKeyStatus(k);
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const api = (window as unknown as { electronAPI: {
    signInEmail: (e: string, p: string) => Promise<{ user: AuthUser | null; error: string | null; hasLocalData: boolean }>;
    signUpEmail: (e: string, p: string) => Promise<{ user: AuthUser | null; error: string | null; hasLocalData: boolean }>;
    uploadLocalData: () => Promise<{ uploaded: number; error: string | null }>;
    discardLocalData: () => Promise<{ error: string | null }>;
  } }).electronAPI;

  const handleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    const result = await api.signInEmail(authEmail, authPassword);
    setAuthLoading(false);
    if (result.error) {
      setAuthError(result.error);
    } else {
      setAuthEmail('');
      setAuthPassword('');
      // The main process reports this from *before* it touched anything, and it
      // leaves local rows in place until the user answers.
      if (result.hasLocalData) setShowUploadPrompt(true);
    }
  };

  const handleSignUp = async () => {
    setAuthLoading(true);
    setAuthError(null);
    const result = await api.signUpEmail(authEmail, authPassword);
    setAuthLoading(false);
    if (result.error) {
      setAuthError(result.error);
    } else {
      setAuthEmail('');
      setAuthPassword('');
      if (result.hasLocalData) setShowUploadPrompt(true);
    }
  };

  const updateSetting = async <K extends keyof SettingsType>(
    key: K,
    value: SettingsType[K]
  ) => {
    const updated = await ipc.updateSettings({ [key]: value } as Partial<SettingsType>);
    setSettings(updated);
  };

  const updateShortcut = async (
    key: keyof SettingsType['shortcuts'],
    value: string
  ) => {
    if (!settings) return;
    const updated = await ipc.updateSettings({
      shortcuts: { ...settings.shortcuts, [key]: value },
    });
    setSettings(updated);
  };

  if (!settings) {
    return (
      <div className="flex-1 flex items-center justify-center text-slate-500 text-sm">
        Loading...
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-w-0 bg-white dark:bg-slate-900">
      {/* Title bar drag area */}
      <div
        className="h-7 flex-shrink-0"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      />

      {/* Header */}
      <div className="px-6 pb-4 flex-shrink-0 flex items-center justify-between">
        <h1
          className="text-xl font-semibold text-slate-900 dark:text-slate-100"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          Settings
        </h1>
        <button
          onClick={onClose}
          className="text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 text-sm transition-colors"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          Done
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-6 pb-6 space-y-6">
        {/* Account & Sync */}
        <section>
          <h3 className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-500 font-medium mb-3">
            Account
          </h3>
          {syncMode === 'synced' && authUser ? (
            <div className="space-y-3" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
              <div className="flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full ${syncStatus === 'idle' ? 'bg-green-500' : syncStatus === 'syncing' ? 'bg-yellow-500 animate-pulse' : 'bg-red-500'}`} />
                <span className="text-sm text-slate-700 dark:text-slate-300">{authUser.email}</span>
                <span className="text-[10px] text-slate-400 ml-auto capitalize">{syncStatus}</span>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={async () => {
                    await (window as unknown as { electronAPI: { syncNow: () => Promise<void> } }).electronAPI.syncNow();
                  }}
                  className="px-3 py-1.5 rounded-md text-xs bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                >
                  Sync Now
                </button>
                <button
                  onClick={async () => {
                    if (confirm('Signing out will remove all local data and switch to local-only mode. Continue?')) {
                      await (window as unknown as { electronAPI: { signOut: () => Promise<void> } }).electronAPI.signOut();
                    }
                  }}
                  className="px-3 py-1.5 rounded-md text-xs bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400 hover:bg-red-200 dark:hover:bg-red-800/40 transition-colors"
                >
                  Sign Out
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
              <p className="text-[11px] text-slate-500 dark:text-slate-600 leading-relaxed">
                Sign in to sync across devices. AI features included — no API keys needed.
              </p>
              <input
                type="email"
                placeholder="Email"
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                className="w-full px-3 py-1.5 rounded-md text-xs bg-slate-100 border border-slate-200 text-slate-800 placeholder-slate-400 dark:bg-slate-800 dark:border-white/5 dark:text-slate-200 dark:placeholder-slate-600 focus:outline-none focus:border-slate-500"
              />
              <input
                type="password"
                placeholder="Password"
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && authEmail && authPassword) {
                    handleSignIn();
                  }
                }}
                className="w-full px-3 py-1.5 rounded-md text-xs bg-slate-100 border border-slate-200 text-slate-800 placeholder-slate-400 dark:bg-slate-800 dark:border-white/5 dark:text-slate-200 dark:placeholder-slate-600 focus:outline-none focus:border-slate-500"
              />
              {authError && <p className="text-[11px] text-red-500">{authError}</p>}
              {uploadResult && <p className="text-[11px] text-green-500">{uploadResult}</p>}
              <div className="flex gap-2">
                <button
                  onClick={handleSignIn}
                  disabled={authLoading || !authEmail || !authPassword}
                  className="px-4 py-2 rounded-lg bg-accent-blue/20 hover:bg-accent-blue/30 text-accent-blue text-sm transition-colors disabled:opacity-30"
                >
                  {authLoading ? 'Signing in...' : 'Sign In'}
                </button>
                <button
                  onClick={handleSignUp}
                  disabled={authLoading || !authEmail || !authPassword}
                  className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-400 text-sm transition-colors disabled:opacity-30"
                >
                  Sign Up
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Appearance */}
        <section>
          <h3 className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-500 font-medium mb-3">
            Appearance
          </h3>
          <div className="space-y-1">
            {(['dark', 'light'] as const).map((t) => (
              <label key={t} className="flex items-center gap-2 py-1 cursor-pointer" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
                <input
                  type="radio"
                  name="theme"
                  checked={(settings.theme ?? 'dark') === t}
                  onChange={() => updateSetting('theme', t)}
                  className="accent-accent-blue"
                />
                <span className="text-sm text-slate-700 dark:text-slate-300 capitalize">{t === 'dark' ? 'Dark' : 'Light'}</span>
              </label>
            ))}
          </div>
        </section>

        {/* Keyboard Shortcuts */}
        <section>
          <h3 className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-500 font-medium mb-3">
            Keyboard Shortcuts
          </h3>
          <div className="space-y-2">
            {SHORTCUT_LABELS.map(({ key, label }) => (
              <div
                key={key}
                className="flex items-center justify-between"
              >
                <span className="text-sm text-slate-700 dark:text-slate-300">{label}</span>
                <ShortcutInput
                  value={settings.shortcuts[key]}
                  onChange={(val) => updateShortcut(key, val)}
                />
              </div>
            ))}
          </div>
        </section>

        {/* Overlay Behavior */}
        <section>
          <h3 className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-500 font-medium mb-3">
            Overlay Auto-Dismiss
          </h3>
          <div className="space-y-1">
            {DISMISS_OPTIONS.map((opt) => (
              <label
                key={String(opt.value)}
                className="flex items-center gap-2 py-1 cursor-pointer"
                style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
              >
                <input
                  type="radio"
                  name="overlayDismiss"
                  checked={settings.overlayDismiss === opt.value}
                  onChange={() => updateSetting('overlayDismiss', opt.value)}
                  className="accent-accent-blue"
                />
                <span className="text-sm text-slate-700 dark:text-slate-300">{opt.label}</span>
              </label>
            ))}
          </div>
        </section>

        {/* New Task Preview Duration */}
        <section>
          <h3 className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-500 font-medium mb-3">
            New Task Preview Duration
          </h3>
          <p className="text-[10px] text-slate-500 dark:text-slate-600 mb-2">
            How long to show the created task before closing
          </p>
          <div className="space-y-1">
            {NEW_TASK_DISMISS_OPTIONS.map((opt) => (
              <label
                key={opt.value}
                className="flex items-center gap-2 py-1 cursor-pointer"
                style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
              >
                <input
                  type="radio"
                  name="newTaskDismiss"
                  checked={settings.newTaskDismiss === opt.value}
                  onChange={() => updateSetting('newTaskDismiss', opt.value)}
                  className="accent-accent-blue"
                />
                <span className="text-sm text-slate-700 dark:text-slate-300">{opt.label}</span>
              </label>
            ))}
          </div>
        </section>

        {/* Groups */}
        <section>
          <h3 className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-500 font-medium mb-3">
            Groups
          </h3>
          <div className="space-y-1">
            {storeGroups.map((g) => (
              <div
                key={g.id}
                draggable={!g.is_default && editingGroupId !== g.id}
                onDragStart={() => setDragGroupId(g.id)}
                onDragEnd={() => setDragGroupId(null)}
                onDragOver={(e) => { if (!g.is_default) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } }}
                onDrop={async () => {
                  if (!dragGroupId || dragGroupId === g.id || g.is_default) return;
                  const nonDefault = storeGroups.filter((gr) => !gr.is_default);
                  const fromIdx = nonDefault.findIndex((gr) => gr.id === dragGroupId);
                  const toIdx = nonDefault.findIndex((gr) => gr.id === g.id);
                  if (fromIdx < 0 || toIdx < 0) return;
                  const reordered = [...nonDefault];
                  const [moved] = reordered.splice(fromIdx, 1);
                  reordered.splice(toIdx, 0, moved);
                  for (let i = 0; i < reordered.length; i++) {
                    if (reordered[i].order !== i + 1) {
                      await ipc.updateGroup(reordered[i].id, { order: i + 1 });
                    }
                  }
                  setDragGroupId(null);
                }}
                className={`group/group flex items-center gap-2 rounded-md px-2 py-1.5 transition-colors ${
                  dragGroupId === g.id ? 'opacity-40' : dragGroupId && !g.is_default ? 'hover:bg-slate-100 dark:hover:bg-white/5' : ''
                }`}
                style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
              >
                {!g.is_default && (
                  <span className="flex-shrink-0 cursor-grab active:cursor-grabbing text-slate-400 dark:text-slate-600 hover:text-slate-600 dark:hover:text-slate-400 transition-colors" title="Drag to reorder">
                    <svg className="w-3.5 h-3.5" viewBox="0 0 16 16" fill="currentColor">
                      <circle cx="5" cy="3" r="1.2" /><circle cx="11" cy="3" r="1.2" />
                      <circle cx="5" cy="8" r="1.2" /><circle cx="11" cy="8" r="1.2" />
                      <circle cx="5" cy="13" r="1.2" /><circle cx="11" cy="13" r="1.2" />
                    </svg>
                  </span>
                )}
                {editingGroupId === g.id ? (
                  <input
                    value={editGroupName}
                    onChange={(e) => setEditGroupName(e.target.value)}
                    onBlur={async () => {
                      const name = editGroupName.trim();
                      if (name && name !== g.name) await ipc.updateGroup(g.id, { name });
                      setEditingGroupId(null);
                    }}
                    onKeyDown={async (e) => {
                      if (e.key === 'Enter') {
                        const name = editGroupName.trim();
                        if (name && name !== g.name) await ipc.updateGroup(g.id, { name });
                        setEditingGroupId(null);
                      }
                      if (e.key === 'Escape') setEditingGroupId(null);
                    }}
                    autoFocus
                    className="flex-1 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 rounded-md px-2.5 py-1 text-sm outline-none"
                  />
                ) : (
                  <span className={`flex-1 text-sm ${g.is_default ? 'text-text-muted' : 'text-slate-700 dark:text-slate-300'}`}>
                    <span>{g.name}</span>
                    {g.is_default && <span className="ml-1 text-[10px] text-text-muted">(default)</span>}
                  </span>
                )}
                {!g.is_default && (
                  <>
                    <button
                      onClick={() => { setEditingGroupId(g.id); setEditGroupName(g.name); }}
                      className="opacity-0 group-hover/group:opacity-100 text-slate-400 hover:text-accent-blue text-xs transition-opacity"
                      aria-label={`Rename group ${g.name}`}
                      title="Rename"
                    >
                      <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                      </svg>
                    </button>
                    <button
                      onClick={async () => {
                        if (!(await ipc.confirmDeleteGroup(g.id, g.name))) return;
                        await ipc.deleteGroup(g.id);
                      }}
                      className="opacity-0 group-hover/group:opacity-100 text-slate-400 hover:text-red-400 text-xs transition-opacity"
                      aria-label={`Delete group ${g.name}`}
                      title="Delete group"
                    >
                      <span aria-hidden="true">{'\u2715'}</span>
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>
          <div className="mt-2" style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}>
            <input
              type="text"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              onKeyDown={async (e) => {
                if (e.key === 'Enter') {
                  const name = newGroupName.trim();
                  if (name) {
                    await ipc.createGroup(name);
                    setNewGroupName('');
                  }
                }
              }}
              placeholder="New group..."
              className="w-full bg-transparent border border-dashed border-slate-300 dark:border-white/10 text-slate-700 dark:text-slate-300 placeholder:text-slate-400 dark:placeholder:text-slate-600 rounded-md px-2.5 py-1 text-xs outline-none focus:border-accent-blue/50 transition-colors"
            />
          </div>
        </section>

        {/* Task Completion Behavior */}
        <section>
          <h3 className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-500 font-medium mb-3">
            When a Task is Completed
          </h3>
          <div className="space-y-1">
            <label
              className="flex items-center gap-2 py-1 cursor-pointer"
              style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
            >
              <input
                type="radio"
                name="completionBehavior"
                checked={settings.taskCompletionBehavior === 'completed'}
                onChange={() => updateSetting('taskCompletionBehavior', 'completed')}
                className="accent-accent-blue"
              />
              <span className="text-sm text-slate-700 dark:text-slate-300">Move to completed</span>
            </label>
            <label
              className="flex items-center gap-2 py-1 cursor-pointer"
              style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
            >
              <input
                type="radio"
                name="completionBehavior"
                checked={settings.taskCompletionBehavior === 'delete'}
                onChange={() => updateSetting('taskCompletionBehavior', 'delete')}
                className="accent-accent-blue"
              />
              <div>
                <span className="text-sm text-slate-700 dark:text-slate-300">Delete permanently</span>
                <p className="text-[10px] text-slate-500 dark:text-slate-600 mt-0.5">
                  Task and all its data will be removed
                </p>
              </div>
            </label>
          </div>
        </section>

        {/* Overlay Behavior */}
        <section>
          <h3 className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-500 font-medium mb-3">
            Window Behavior
          </h3>
          <label
            className="flex items-center gap-2 py-1 cursor-pointer"
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          >
            <input
              type="checkbox"
              checked={settings.hideMainOnOverlay}
              onChange={() => updateSetting('hideMainOnOverlay', !settings.hideMainOnOverlay)}
              className="accent-accent-blue"
            />
            <div>
              <span className="text-sm text-slate-700 dark:text-slate-300">Hide main window when using shortcuts</span>
              <p className="text-[10px] text-slate-500 dark:text-slate-600 mt-0.5">
                Minimizes the log window so it doesn't appear behind the overlay
              </p>
            </div>
          </label>
        </section>

        {/* API Keys — only shown in local mode */}
        {syncMode === 'local' && <section>
          <h3 className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-500 font-medium mb-1">
            API Keys
          </h3>
          <p className="text-[10px] text-slate-500 dark:text-slate-600 mb-3">
            Keys are encrypted and stored on your device using macOS Keychain.
          </p>
          <div className="space-y-3">
            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">OpenAI API Key</label>
              <div className="flex gap-2 items-center">
                {keyStatus?.openaiApiKey && !openaiInput && (
                  <span className="text-xs text-slate-400 dark:text-slate-500 font-mono">{keyStatus.openaiApiKey}</span>
                )}
                <input
                  type="password"
                  placeholder={keyStatus?.openaiApiKey ? 'Enter new key to replace' : 'sk-...'}
                  value={openaiInput}
                  onChange={e => setOpenaiInput(e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded-md text-xs bg-slate-100 border border-slate-200 text-slate-800 placeholder-slate-400 dark:bg-slate-800 dark:border-white/5 dark:text-slate-200 dark:placeholder-slate-600 focus:outline-none focus:border-slate-500"
                  style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">Anthropic API Key</label>
              <div className="flex gap-2 items-center">
                {keyStatus?.anthropicApiKey && !anthropicInput && (
                  <span className="text-xs text-slate-400 dark:text-slate-500 font-mono">{keyStatus.anthropicApiKey}</span>
                )}
                <input
                  type="password"
                  placeholder={keyStatus?.anthropicApiKey ? 'Enter new key to replace' : 'sk-ant-...'}
                  value={anthropicInput}
                  onChange={e => setAnthropicInput(e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded-md text-xs bg-slate-100 border border-slate-200 text-slate-800 placeholder-slate-400 dark:bg-slate-800 dark:border-white/5 dark:text-slate-200 dark:placeholder-slate-600 focus:outline-none focus:border-slate-500"
                  style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
                />
              </div>
            </div>
            <div className="flex items-center gap-3">
              <button
                onClick={async () => {
                  await ipc.saveApiKeys({
                    openaiApiKey: openaiInput || '',
                    anthropicApiKey: anthropicInput || '',
                  });
                  setOpenaiInput('');
                  setAnthropicInput('');
                  const k = await ipc.getApiKeys();
                  setKeyStatus(k);
                  setKeySaved(true);
                  setTimeout(() => setKeySaved(false), 2000);
                }}
                disabled={!openaiInput && !anthropicInput}
                className="px-4 py-2 rounded-lg bg-accent-blue/20 hover:bg-accent-blue/30 text-accent-blue text-sm transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
              >
                Save Keys
              </button>
              {keySaved && <span className="text-xs text-green-600 dark:text-green-400">Saved</span>}
            </div>
          </div>
        </section>}

        {/* Reset to Defaults */}
        <section className="pt-2">
          <button
            onClick={async () => {
              const updated = await ipc.resetSettings();
              setSettings(updated);
            }}
            className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-400 dark:hover:text-slate-300 text-sm transition-colors"
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          >
            Reset to Defaults
          </button>
        </section>

      </div>

      {showUploadPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4">
          <div
            className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-slate-800"
            style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
          >
            <h3 className="mb-2 text-base font-semibold text-slate-900 dark:text-slate-100">
              You have work saved on this Mac
            </h3>
            <p className="mb-4 text-sm text-slate-600 dark:text-slate-400">
              Upload it to your account to keep it, or discard it and use the data already in
              your account. Discarding cannot be undone.
            </p>
            {uploadPromptError && (
              <p className="mb-3 text-sm text-red-500">{uploadPromptError}</p>
            )}
            <div className="flex justify-end gap-2">
              <button
                disabled={uploadBusy}
                onClick={async () => {
                  setUploadBusy(true);
                  setUploadPromptError(null);
                  const res = await api.discardLocalData();
                  setUploadBusy(false);
                  if (res.error) {
                    setUploadPromptError(res.error);
                    return;
                  }
                  setShowUploadPrompt(false);
                  fetchData();
                }}
                className="rounded-md px-3 py-1.5 text-sm text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                Discard local data
              </button>
              <button
                disabled={uploadBusy}
                onClick={async () => {
                  setUploadBusy(true);
                  setUploadPromptError(null);
                  const res = await api.uploadLocalData();
                  setUploadBusy(false);
                  if (res.error) {
                    setUploadPromptError(res.error);
                    return;
                  }
                  setShowUploadPrompt(false);
                  fetchData();
                }}
                className="rounded-md bg-accent-blue px-3 py-1.5 text-sm font-medium text-slate-900 transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {uploadBusy ? 'Working…' : 'Upload to my account'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
