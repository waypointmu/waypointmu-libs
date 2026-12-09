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
import { umppRanges } from '../../lib/umpp/language';
import type { HighlightOptions } from '../../lib/umpp/language';
import type { LineMarker } from '../../lib/umpp/gutter';
import '../../styles/codeeditor.css';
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
}

/** CodeMirror over an UMPP source: highlighting and a gutter marker for each diagnostic. */
export default function UmppEditor({ value, onChange, highlight, markers, ariaLabel = 'Mushcode source' }: UmppEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const cb = useRef({ onChange, highlight });
  cb.current = { onChange, highlight };

  useEffect(() => {
    const parent = host.current;
    if (!parent) return;
    const v = new EditorView({
      parent,
      state: EditorState.create({
        doc: value,
        extensions: [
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
