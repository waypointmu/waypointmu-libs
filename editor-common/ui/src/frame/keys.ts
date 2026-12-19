// The window's own shortcuts while the frame has the keyboard: the window never sees those keys, so
// the frame asks it for the action. Same conditions as the client's global-keys.ts had in the
// editor view.
import type { AppAction } from './protocol';

export function appKey(e: KeyboardEvent, mac: boolean): AppAction | null {
  const k = e.key.toLowerCase();
  if (e.key === 'F12' || (e.altKey && (e.metaKey || e.ctrlKey) && e.code === 'KeyI')) return { name: 'devtools' };
  if (e.key === 'F1' || (e.metaKey && e.key === '?')) return { name: 'help' };
  if (e.altKey && !e.ctrlKey && !e.metaKey && /^Digit[1-9]$/.test(e.code)) {
    return { name: 'world', index: Number(e.code.slice(5)) - 1 };
  }
  if (e.ctrlKey && e.key === 'Tab') return { name: e.shiftKey ? 'previous-world' : 'next-world' };
  // Cmd-E, or Ctrl-E where the code editor has not taken it (end of line on a Mac)
  if (k === 'e' && !e.shiftKey && !e.altKey && (e.metaKey || (e.ctrlKey && !e.defaultPrevented && !(mac && inText(e))))) {
    return { name: 'toggle' };
  }
  if (e.ctrlKey && !e.shiftKey && !e.metaKey && k === 'o') return { name: 'worlds' };
  if ((e.ctrlKey || e.metaKey) && e.key === ',') return { name: 'settings' };
  return null;
}

const inText = (e: KeyboardEvent): boolean => !!(e.target as HTMLElement | null)?.closest?.('input,textarea,.cm-editor');
