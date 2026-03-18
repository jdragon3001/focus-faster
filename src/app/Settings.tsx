import { useState, useEffect, useCallback } from 'react';
import type { Settings as SettingsType } from '../shared/types';
import { ipc } from '../lib/ipc';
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
  { key: 'logUpdate', label: 'Log Update' },
  { key: 'newTask', label: 'New Task' },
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
          ? 'bg-accent-purple/20 text-accent-purple border border-accent-purple/30'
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

  const fetchData = useCallback(async () => {
    const s = await ipc.getSettings();
    setSettings(s);
    const k = await ipc.getApiKeys();
    setKeyStatus(k);
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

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
                  className="accent-accent-purple"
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
                  className="accent-accent-purple"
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
                  className="accent-accent-purple"
                />
                <span className="text-sm text-slate-700 dark:text-slate-300">{opt.label}</span>
              </label>
            ))}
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
                className="accent-accent-purple"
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
                className="accent-accent-purple"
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
              className="accent-accent-purple"
            />
            <div>
              <span className="text-sm text-slate-700 dark:text-slate-300">Hide main window when using shortcuts</span>
              <p className="text-[10px] text-slate-500 dark:text-slate-600 mt-0.5">
                Minimizes the log window so it doesn't appear behind the overlay
              </p>
            </div>
          </label>
        </section>

        {/* API Keys */}
        <section>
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
                className="px-4 py-2 rounded-lg bg-accent-purple/20 hover:bg-accent-purple/30 text-accent-purple text-sm transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
              >
                Save Keys
              </button>
              {keySaved && <span className="text-xs text-green-600 dark:text-green-400">Saved</span>}
            </div>
          </div>
        </section>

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
    </div>
  );
}
