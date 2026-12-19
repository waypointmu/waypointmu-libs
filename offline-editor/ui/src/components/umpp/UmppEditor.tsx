import { useEffect, useRef } from 'react';
import { EditorState } from '@codemirror/state';
import type { Extension } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, drawSelection, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view';
import type { DecorationSet, ViewUpdate } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { RangeSetBuilder } from '@codemirror/state';
import { lintGutter, setDiagnostics } from '@codemirror/lint';
import type { Diagnostic } from '@codemirror/lint';
import { searchKeymap, search } from '@codemirror/search';
import { editorContextMenu } from '../../../../../editor-common/ui/src/components/codeeditor/contextMenu';
import { reformatRegion } from '../../../../../editor-common/ui/src/components/codeeditor/format';
import type { FormatHooks } from '../../../../../editor-common/ui/src/components/codeeditor/format';
import { umppRanges } from '../../lib/umpp/language';
import { umppRegionRules } from '../../lib/umpp/regionRules';
import type { HighlightOptions } from '../../lib/umpp/language';
import type { LineMarker } from '../../lib/umpp/gutter';
import '../../../../../editor-common/ui/src/styles/codeeditor.css';
import '../../styles/umpp.css';

const HIGHLIGHT_LIMIT = 400_000;
const marks = new Map<string, Decoration>();
const mark = (c: string): Decoration => {
  let d = marks.get(c);
  if (!d) marks.set(c, (d = Decoration.mark({ class: c })));
  return d;
};

/** The language mode: ranges from lib/umpp/language, recomputed on every edit. */
function highlighter(opts: () => HighlightOptions): Extension {
  const build = (view: EditorView): DecorationSet => {
    const b = new RangeSetBuilder<Decoration>();
    const doc = view.state.doc;
    if (doc.length > HIGHLIGHT_LIMIT) return b.finish();
    const rs = umppRanges(doc.toString(), opts())
      .filter((r) => r.className && r.to > r.from)
      .sort((a, c) => a.from - c.from || a.to - c.to);
    for (const r of rs) b.add(r.from, r.to, mark(r.className));
    return b.finish();
  };
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(v: EditorView) {
        this.decorations = build(v);
      }
      update(u: ViewUpdate): void {
        if (u.docChanged || u.transactions.some((t) => t.annotation(rehighlight))) this.decorations = build(u.view);
      }
    },
    { decorations: (v) => v.decorations },
  );
}
import { Annotation } from '@codemirror/state';
const rehighlight = Annotation.define<boolean>();

export interface UmppEditorProps {
  value: string;
  onChange(v: string): void;
  highlight: HighlightOptions;
  markers: LineMarker[];
  ariaLabel?: string;
  /** Move the cursor to a line (and select `name` on it when it is there). A new `nonce` repeats the same move. */
  reveal?: { line: number; name?: string; nonce: number } | null;
  /** Options for Expand / Collapse (indent width, line width, ...). */
  formatOptions?: import('../../../../../editor-common/ui/src/lib/format').FormatOptions;
  /** Told after Expand / Collapse when commands were left as they were. */
  onFormatNotice?(message: string): void;
  /** The file cannot be changed here (read from disk by the host). */
  readOnly?: boolean;
  /** F12 or Ctrl/Cmd-click on a name: go to the place it is #define'd. */
  onGoToDefinition?(name: string): void;
  /** Shift-F12: set a value that replaces the name's #define for uploads. */
  onOverride?(name: string): void;
}

/** CodeMirror over an UMPP source: highlighting and a gutter marker for each diagnostic. */
export default function UmppEditor({ value, onChange, highlight, markers, ariaLabel = 'Mushcode source', formatOptions, onFormatNotice, reveal, readOnly, onGoToDefinition, onOverride }: UmppEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const cb = useRef({ onChange, highlight, formatOptions, onFormatNotice, onGoToDefinition, onOverride });
  cb.current = { onChange, highlight, formatOptions, onFormatNotice, onGoToDefinition, onOverride };
  /** The name under the cursor (or the click). */
  const nameAt = (v: EditorView, pos: number): string | null => {
    const w = v.state.wordAt(pos);
    const t = w ? v.state.sliceDoc(w.from, w.to) : '';
    return /^[A-Za-z_][A-Za-z0-9_]*$/.test(t) ? t : null;
  };
  const hooks = useRef<() => FormatHooks>(() => ({
    options: () => cb.current.formatOptions,
    notice: (m) => cb.current.onFormatNotice?.(m),
    rules: () => umppRegionRules({ strictAdam: cb.current.highlight.strictAdam, markerPattern: cb.current.highlight.markerPattern }),
  })).current;

  useEffect(() => {
    const parent = host.current;
    if (!parent) return;
    const v = new EditorView({
      parent,
      state: EditorState.create({
        doc: value,
        extensions: [
          editorContextMenu(hooks),
          // Shift-Alt-F / Shift-Alt-C: the selected commands, or all of them
          keymap.of([
            { key: 'Shift-Alt-f', run: (v) => (reformatRegion(v, 'expand', v.state.selection.main.empty ? 'all' : 'selection', hooks()), true), preventDefault: true },
            { key: 'Shift-Alt-c', run: (v) => (reformatRegion(v, 'compact', v.state.selection.main.empty ? 'all' : 'selection', hooks()), true), preventDefault: true },
          ]),
          // F12 / Ctrl-click or Cmd-click: where the name is #define'd. Shift-F12: override its value.
          keymap.of([
            { key: 'F12', run: (v) => { const n = nameAt(v, v.state.selection.main.head); if (n) cb.current.onGoToDefinition?.(n); return true; }, preventDefault: true },
            { key: 'Shift-F12', run: (v) => { const n = nameAt(v, v.state.selection.main.head); if (n) cb.current.onOverride?.(n); return true; }, preventDefault: true },
          ]),
          EditorView.domEventHandlers({
            mousedown: (e, v) => {
              if (!(e.metaKey || e.ctrlKey) || e.button !== 0) return false;
              const pos = v.posAtCoords({ x: e.clientX, y: e.clientY });
              const n = pos === null ? null : nameAt(v, pos);
              if (!n) return false;
              e.preventDefault();
              cb.current.onGoToDefinition?.(n);
              return true;
            },
          }),
          ...(readOnly ? [EditorState.readOnly.of(true), EditorView.editable.of(true)] : []),
          keymap.of([...searchKeymap, ...historyKeymap, ...defaultKeymap]),
          history(),
          drawSelection(),
          highlightActiveLine(),
          lineNumbers(),
          lintGutter(),
          search({ top: true }),
          EditorView.contentAttributes.of({ 'aria-label': ariaLabel, 'aria-multiline': 'true', spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off' }),
          highlighter(() => cb.current.highlight),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) cb.current.onChange(u.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = v;
    return () => {
      v.destroy();
      view.current = null;
    };
    // created once; value and markers flow in through the effects below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const cur = v.state.doc.toString();
    if (cur !== value) v.dispatch({ changes: { from: 0, to: cur.length, insert: value } });
  }, [value]);

  useEffect(() => {
    const v = view.current;
    if (!v) return;
    v.dispatch({ annotations: rehighlight.of(true) });
  }, [highlight.macros, highlight.strictAdam, highlight.markerPattern]);

  useEffect(() => {
    const v = view.current;
    if (!v || !reveal) return;
    const doc = v.state.doc;
    const ln = doc.line(Math.min(Math.max(1, reveal.line), doc.lines));
    let from = ln.from;
    let to = ln.from;
    if (reveal.name) {
      const re = new RegExp(`(?<![A-Za-z0-9_])${reveal.name.replace(/[^A-Za-z0-9_]/g, '\\$&')}(?![A-Za-z0-9_])`);
      const m = re.exec(ln.text) ?? new RegExp(reveal.name.replace(/[^A-Za-z0-9_]/g, '\\$&')).exec(ln.text);
      if (m) {
        from = ln.from + m.index;
        to = from + m[0].length;
      }
    }
    v.dispatch({ selection: { anchor: from, head: to }, effects: EditorView.scrollIntoView(from, { y: 'center' }) });
    v.focus();
    // a new nonce is a new request
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal?.nonce]);

  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const doc = v.state.doc;
    const diags: Diagnostic[] = markers
      .filter((m) => m.line >= 1 && m.line <= doc.lines)
      .map((m) => {
        const l = doc.line(m.line);
        return {
          from: l.from,
          to: Math.max(l.from, l.to),
          severity: m.severity === 'info' ? 'info' : m.severity,
          message: m.where ? `${m.message} (in ${m.where})` : m.message,
          source: 'umpp',
        };
      });
    v.dispatch(setDiagnostics(v.state, diags));
  }, [markers, value]);

  return <div className="codeeditor um-editor" ref={host} />;
}
