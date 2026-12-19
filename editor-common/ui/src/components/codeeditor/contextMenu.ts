import { EditorView } from '@codemirror/view';
import type { Extension } from '@codemirror/state';
import { EditorSelection } from '@codemirror/state';
import { regionPlan, reformatRegion } from './format';
import type { FormatHooks, RegionScope } from './format';

interface Item {
  id: string;
  label: string;
  enabled: boolean;
  run(): void;
}

let open: { el: HTMLElement; close(): void } | null = null;
export const closeEditorMenu = (): void => open?.close();

/** Cut, Copy, Paste: the page's clipboard where it has one, else the browser's own commands. */
async function clipboard(view: EditorView, what: 'cut' | 'copy' | 'paste', hooks: FormatHooks): Promise<void> {
  const sel = view.state.selection.main;
  view.focus();
  if (what === 'paste') {
    try {
      const text = await navigator.clipboard.readText();
      view.dispatch({ changes: { from: sel.from, to: sel.to, insert: text }, selection: EditorSelection.cursor(sel.from + text.length), userEvent: 'input.paste', scrollIntoView: true });
    } catch {
      hooks.notice?.('This page may not read the clipboard: paste with the keyboard (Ctrl/Cmd-V)');
    }
    return;
  }
  const text = view.state.sliceDoc(sel.from, sel.to);
  let done = false;
  if (typeof document.execCommand === 'function') {
    try {
      done = document.execCommand(what);
    } catch {
      done = false;
    }
  }
  if (!done) {
    try {
      await navigator.clipboard.writeText(text);
      if (what === 'cut') view.dispatch({ changes: { from: sel.from, to: sel.to }, userEvent: 'delete.cut' });
    } catch {
      hooks.notice?.(`This page may not use the clipboard: ${what} with the keyboard (Ctrl/Cmd-${what === 'cut' ? 'X' : 'C'})`);
    }
  }
}

function items(view: EditorView, hooks: FormatHooks, close: () => void): Item[] {
  const sel = view.state.selection.main;
  const ro = view.state.readOnly;
  const has = !sel.empty;
  const can = (mode: 'expand' | 'compact', scope: RegionScope): boolean => !ro && regionPlan(view, mode, scope, hooks) !== null;
  const fmt = (mode: 'expand' | 'compact', scope: RegionScope) => (): void => void reformatRegion(view, mode, scope, hooks);
  return [
    { id: 'cut', label: 'Cut', enabled: !ro && has, run: () => void clipboard(view, 'cut', hooks) },
    { id: 'copy', label: 'Copy', enabled: has, run: () => void clipboard(view, 'copy', hooks) },
    { id: 'paste', label: 'Paste', enabled: !ro, run: () => void clipboard(view, 'paste', hooks) },
    { id: 'selectall', label: 'Select all', enabled: true, run: () => view.dispatch({ selection: EditorSelection.range(0, view.state.doc.length) }) },
    { id: 'sep', label: '', enabled: false, run: close },
    // with nothing selected the first two act on the command under the cursor
    { id: 'expand', label: has ? 'Expand selection' : 'Expand command at cursor', enabled: can('expand', 'selection'), run: fmt('expand', 'selection') },
    { id: 'collapse', label: has ? 'Collapse selection' : 'Collapse command at cursor', enabled: can('compact', 'selection'), run: fmt('compact', 'selection') },
    { id: 'expandall', label: 'Expand all', enabled: can('expand', 'all'), run: fmt('expand', 'all') },
    { id: 'collapseall', label: 'Collapse all', enabled: can('compact', 'all'), run: fmt('compact', 'all') },
  ];
}

/** Show the menu at a point of the viewport. */
export function showEditorMenu(view: EditorView, x: number, y: number, hooks: FormatHooks): void {
  closeEditorMenu();
  const doc = view.dom.ownerDocument;
  const el = doc.createElement('div');
  el.className = 'cm-ctxmenu';
  el.setAttribute('role', 'menu');
  el.setAttribute('aria-label', 'Editor actions');
  el.tabIndex = -1;
  const cleanup: (() => void)[] = [];
  const close = (refocus = true): void => {
    if (open?.el !== el) return;
    open = null;
    cleanup.forEach((f) => f());
    el.remove();
    if (refocus) view.focus();
  };
  const list = items(view, hooks, close);
  const nodes: HTMLElement[] = [];
  for (const it of list) {
    if (it.id === 'sep') {
      const s = doc.createElement('div');
      s.setAttribute('role', 'separator');
      s.className = 'cm-ctxmenu-sep';
      el.append(s);
      continue;
    }
    const n = doc.createElement('div');
    n.setAttribute('role', 'menuitem');
    n.dataset.id = it.id;
    n.textContent = it.label;
    n.tabIndex = -1;
    n.setAttribute('aria-disabled', String(!it.enabled));
    n.addEventListener('click', (e) => {
      e.preventDefault();
      if (!it.enabled) return;
      close(false);
      it.run();
      if (it.id !== 'selectall') view.focus();
    });
    n.addEventListener('mousemove', () => n.focus());
    el.append(n);
    nodes.push(n);
  }
  const enabled = (): HTMLElement[] => nodes.filter((n) => n.getAttribute('aria-disabled') !== 'true');
  el.addEventListener('keydown', (e) => {
    const en = enabled();
    const i = en.indexOf(doc.activeElement as HTMLElement);
    const go = (k: number): void => {
      if (en.length) en[(k + en.length) % en.length].focus();
    };
    switch (e.key) {
      case 'ArrowDown': go(i + 1); break;
      case 'ArrowUp': go(i < 0 ? -1 : i - 1); break;
      case 'Home': go(0); break;
      case 'End': go(-1); break;
      case 'Enter':
      case ' ':
        if (i >= 0) en[i].click();
        break;
      case 'Escape': close(); break;
      case 'Tab': close(); return;
      default: return;
    }
    e.preventDefault();
    e.stopPropagation();
  });
  const away = (e: Event): void => {
    if (!el.contains(e.target as Node)) close(false);
  };
  doc.addEventListener('pointerdown', away, true);
  doc.addEventListener('mousedown', away, true);
  const win = doc.defaultView;
  win?.addEventListener('resize', () => close(false));
  win?.addEventListener('blur', () => close(false));
  cleanup.push(() => doc.removeEventListener('pointerdown', away, true), () => doc.removeEventListener('mousedown', away, true));
  doc.body.append(el);
  open = { el, close };
  // keep it on screen
  const w = win?.innerWidth ?? 0;
  const h = win?.innerHeight ?? 0;
  const r = el.getBoundingClientRect();
  el.style.left = `${Math.max(0, w && r.width ? Math.min(x, w - r.width - 4) : x)}px`;
  el.style.top = `${Math.max(0, h && r.height ? Math.min(y, h - r.height - 4) : y)}px`;
  (enabled()[0] ?? el).focus();
}

/**
 * Right-click (or the menu key / Shift-F10) opens an editor menu: Cut, Copy, Paste, Select all and
 * Expand / Collapse for the selection (or the command at the cursor) and for the whole text. Shift +
 * right-click still opens the browser's own menu.
 */
export function editorContextMenu(hooks: () => FormatHooks): Extension {
  return EditorView.domEventHandlers({
    contextmenu(e, view) {
      if (e.shiftKey) return false;
      e.preventDefault();
      const sel = view.state.selection.main;
      let pos: number | null = null;
      try {
        pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
      } catch {
        pos = null;
      }
      // a click outside the selection puts the cursor there, as the native menu does
      if (pos !== null && (sel.empty || pos < sel.from || pos > sel.to)) view.dispatch({ selection: EditorSelection.cursor(pos) });
      showEditorMenu(view, e.clientX, e.clientY, hooks());
      return true;
    },
    keydown(e, view) {
      if (e.key !== 'ContextMenu' && !(e.key === 'F10' && e.shiftKey)) return false;
      e.preventDefault();
      let c: { left: number; bottom: number } | null = null;
      try {
        c = view.coordsAtPos(view.state.selection.main.head);
      } catch {
        c = null;
      }
      const b = view.dom.getBoundingClientRect();
      showEditorMenu(view, c?.left ?? b.left + 8, c?.bottom ?? b.top + 8, hooks());
      return true;
    },
  });
}
