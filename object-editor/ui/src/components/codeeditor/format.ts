import type { Command, EditorView } from '@codemirror/view';
import { EditorSelection } from '@codemirror/state';
import { formatCollapse, formatExpand, mapOffset } from '../../lib/format';
import type { FormatOptions } from '../../lib/format';

export interface FormatHooks {
  options?: () => FormatOptions | undefined;
  /** Called after every attempt: a message when part of the text was left alone, '' otherwise. */
  notice?: (message: string) => void;
}

/**
 * Reformat the selection, or the whole document when nothing is selected. Only the characters that
 * actually change are replaced (so undo is one step and the rest of the document is untouched), and
 * the cursor / selection ends are carried over by counting non-whitespace characters, which a
 * reformat never changes. Returns false when nothing changed.
 */
export function reformat(view: EditorView, mode: 'expand' | 'compact', hooks: FormatHooks = {}): boolean {
  const { state } = view;
  if (state.readOnly) return false;
  const sel = state.selection.main;
  const from = sel.empty ? 0 : sel.from;
  const to = sel.empty ? state.doc.length : sel.to;
  const before = state.sliceDoc(from, to);
  const opts = hooks.options?.();
  const res = mode === 'expand' ? formatExpand(before, opts) : formatCollapse(before, opts);
  hooks.notice?.(
    res.diagnostics.length
      ? `Left ${res.diagnostics.length === 1 ? 'one line' : `${res.diagnostics.length} lines`} unchanged (line ${res.diagnostics[0].line}: ${res.diagnostics[0].message.replace(/^left as is: /, '')})`
      : '',
  );
  const after = res.text;
  if (after === before) return false;
  let p = 0;
  const max = Math.min(before.length, after.length);
  while (p < max && before[p] === after[p]) p++;
  let s = 0;
  while (s < max - p && before[before.length - 1 - s] === after[after.length - 1 - s]) s++;
  const map = (pos: number): number => from + mapOffset(before, after, pos - from);
  view.dispatch({
    changes: { from: from + p, to: from + before.length - s, insert: after.slice(p, after.length - s) },
    selection: sel.empty
      ? EditorSelection.cursor(map(sel.head))
      : EditorSelection.range(map(sel.anchor), map(sel.head)),
    userEvent: 'input.format',
    scrollIntoView: true,
  });
  return true;
}

export const formatCommand =
  (mode: 'expand' | 'compact', hooks: () => FormatHooks): Command =>
  (view) => {
    reformat(view, mode, hooks());
    return true;
  };
