import { ipc } from './ipc';
import type { Settings } from '../shared/types';

export function applyTheme(theme: 'light' | 'dark'): void {
  const t = theme ?? 'dark';
  if (t === 'dark') {
    document.documentElement.classList.add('dark');
  } else {
    document.documentElement.classList.remove('dark');
  }
  localStorage.setItem('theme', t);
}

export function initThemeSync(): void {
  const cached = localStorage.getItem('theme') as 'light' | 'dark' | null;
  applyTheme(cached ?? 'dark');
}

export function initTheme(): void {
  initThemeSync();
  ipc.onSettingsChanged((settings: Settings) => {
    applyTheme(settings.theme ?? 'dark');
  });
}
