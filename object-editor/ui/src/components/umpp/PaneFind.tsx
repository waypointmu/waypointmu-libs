import { useEffect, useRef, useState } from 'react';

export interface PaneFindProps {
  /** the element whose text is searched */
  target: React.RefObject<HTMLElement | null>;
  /** change this when the pane's content changes (tab, result), so the matches are found again */
  content: unknown;
  onClose(): void;
}

type HighlightRegistry = { set(name: string, h: unknown): void; delete(name: string): void };
const registry = (): HighlightRegistry | undefined => (globalThis as unknown as { CSS?: { highlights?: HighlightRegistry } }).CSS?.highlights;

/** Every match of `q` (case-insensitive) in the text under `root`, as DOM ranges. */
export function findRanges(root: HTMLElement, q: string, limit = 2000): Range[] {
  const out: Range[] = [];
  if (!q) return out;
  const needle = q.toLowerCase();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n && out.length < limit; n = walker.nextNode()) {
    const text = (n.nodeValue ?? '').toLowerCase();
    for (let i = text.indexOf(needle); i >= 0 && out.length < limit; i = text.indexOf(needle, i + needle.length)) {
      const r = document.createRange();
      r.setStart(n, i);
      r.setEnd(n, i + needle.length);
      out.push(r);
    }
  }
  return out;
}

/** Find in the result pane: Enter next, Shift+Enter previous, Esc closes. Cmd/Ctrl+F in the pane opens it. */
export function PaneFind({ target, content, onClose }: PaneFindProps) {
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const [count, setCount] = useState(0);
  const ranges = useRef<Range[]>([]);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => input.current?.select(), []);

  // the matches, again when the text asked for or the pane's content changes
  useEffect(() => {
    const root = target.current;
    ranges.current = root ? findRanges(root, q) : [];
    setCount(ranges.current.length);
    setAt(0);
  }, [q, content, target]);

  // show them: every match painted, the current one selected and scrolled to
  useEffect(() => {
    const reg = registry();
    const HighlightCtor = (globalThis as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
    if (reg && HighlightCtor) {
      if (ranges.current.length) reg.set('um-find', new HighlightCtor(...ranges.current));
      else reg.delete('um-find');
    }
    const cur = ranges.current[at];
    if (cur) {
      const el = cur.startContainer.parentElement;
      el?.scrollIntoView?.({ block: 'center' });
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(cur);
    }
  }, [at, count, q, content]);
  useEffect(() => () => registry()?.delete('um-find'), []);

  const step = (d: number): void => {
    if (count === 0) return;
    setAt((a) => (a + d + count) % count);
  };
  return (
    <div className="um-find" role="search" aria-label="Find in this pane">
      <input
        ref={input}
        type="search"
        aria-label="Find"
        placeholder="Find"
        value={q}
        spellCheck={false}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            step(e.shiftKey ? -1 : 1);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          }
        }}
      />
      <span className="um-note" role="status">{q ? (count ? `${at + 1} of ${count}` : 'no matches') : ''}</span>
      <button type="button" aria-label="Previous match" disabled={count === 0} onClick={() => step(-1)}>Previous</button>
      <button type="button" aria-label="Next match" disabled={count === 0} onClick={() => step(1)}>Next</button>
      <button type="button" aria-label="Close find" onClick={onClose}>Close</button>
    </div>
  );
}
