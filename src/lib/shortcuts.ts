/**
 * Convert an Electron accelerator string to platform-native display glyphs.
 *
 * Mac:  Alt->Option, CmdOrCtrl->Cmd, Shift->Shift, Ctrl->Ctrl
 * Windows/Linux: Alt->Alt, CmdOrCtrl->Ctrl, Shift->Shift
 */
const isMac = typeof navigator !== 'undefined'
  ? navigator.platform.toUpperCase().includes('MAC')
  : process.platform === 'darwin';

const MAC_MAP: Record<string, string> = {
  'cmdorctrl': '\u2318',
  'cmd': '\u2318',
  'command': '\u2318',
  'ctrl': '\u2303',
  'control': '\u2303',
  'alt': '\u2325',
  'option': '\u2325',
  'shift': '\u21E7',
};

const WIN_MAP: Record<string, string> = {
  'cmdorctrl': 'Ctrl',
  'cmd': 'Ctrl',
  'command': 'Ctrl',
  'ctrl': 'Ctrl',
  'control': 'Ctrl',
  'alt': 'Alt',
  'option': 'Alt',
  'shift': 'Shift',
};

export function formatShortcut(accelerator: string): string {
  const parts = accelerator.split('+');
  const map = isMac ? MAC_MAP : WIN_MAP;

  const mapped = parts.map((part) => {
    const lower = part.trim().toLowerCase();
    return map[lower] ?? part.trim();
  });

  // On Mac, join with no separator for a compact glyph string
  return isMac ? mapped.join('') : mapped.join('+');
}
