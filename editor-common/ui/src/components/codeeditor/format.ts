import type { Command, EditorView } from '@codemirror/view';
import { EditorSelection } from '@codemirror/state';
import { formatCollapse, formatExpand, mapOffset } from '../../lib/format';
import type { FormatOptions } from '../../lib/format';
import { planRegion } from '../../lib/region';
import type { RegionPlan, RegionRules } from '../../lib/region';

export interface FormatHooks {
  options?: () => FormatOptions | undefined;
  /** Called after every attempt: a message when part of the text was left alone, '' otherwise. */
  notice?: (message: string) => void;
  /** The source's own line rules (a preprocessed source touches only the lines that are commands): lib/region. */
  rules?: () => RegionRules | undefined;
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
  return applyReplacement(view, from, before, res.text);
}

/** Replace a span by `after`: only the changed characters, one transaction, cursor / selection carried over. */
function applyReplacement(view: EditorView, from: number, before: string, after: string): boolean {
  const sel = view.state.selection.main;
  if (after === before) return false;
  let p = 0;
  const max = Math.min(before.length, after.length);
  while (p < max && before[p] === after[p]) p++;
  let s = 0;
  while (s < max - p && before[before.length - 1 - s] === after[after.length - 1 - s]) s++;
  const inside = (pos: number): number => (pos < from ? pos : pos > from + before.length ? pos - before.length + after.length : from + mapOffset(before, after, pos - from));
  view.dispatch({
    changes: { from: from + p, to: from + before.length - s, insert: after.slice(p, after.length - s) },
    selection: sel.empty
      ? EditorSelection.cursor(inside(sel.head))
      : EditorSelection.range(inside(sel.anchor), inside(sel.head)),
    userEvent: 'input.format',
    scrollIntoView: true,
  });
  return true;
}

export type RegionScope = 'selection' | 'all';

/** What Expand / Collapse would replace (null: no command there). The plan only reads the document. */
export function regionPlan(view: EditorView, mode: 'expand' | 'compact', scope: RegionScope, hooks: FormatHooks = {}): RegionPlan | null {
  const sel = view.state.selection.main;
  return planRegion(view.state.doc.toString(), sel.from, sel.to, scope, mode, { rules: hooks.rules?.(), format: hooks.options?.() });
}

/**
 * Expand or collapse the whole lines (and whole commands) the selection touches, or the command under
 * the cursor when nothing is selected, or every command of the document (`scope: 'all'`). With the
 * source's own line rules only command lines are changed. One undo step. Returns false when nothing changed.
 */
export function reformatRegion(view: EditorView, mode: 'expand' | 'compact', scope: RegionScope, hooks: FormatHooks = {}): boolean {
  if (view.state.readOnly) return false;
  const plan = regionPlan(view, mode, scope, hooks);
  if (!plan) {
    hooks.notice?.('There is no command here to ' + (mode === 'expand' ? 'expand' : 'collapse'));
    return false;
  }
  const d = plan.diagnostics;
  hooks.notice?.(
    d.length
      ? `Not ${mode === 'expand' ? 'expanded' : 'collapsed'}: ${d.length === 1 ? 'one command was' : `${d.length} commands were`} left as it is. Line ${d[0].line}: ${d[0].message.replace(/^left as is: /, '')}${d.length > 1 ? ` (and ${d.length - 1} more)` : ''}. Fix that and try again.`
      : '',
  );
  return applyReplacement(view, plan.from, plan.before, plan.after);
}

export const formatCommand =
  (mode: 'expand' | 'compact', hooks: () => FormatHooks): Command =>
  (view) => {
    reformat(view, mode, hooks());
    return true;
  };
