import { useEffect, useRef } from 'react';

export interface SourceViewerProps {
  file: string;
  text: string;
  /** 1-based line to show */
  line: number;
  name?: string;
  onClose(): void;
}

const WINDOW = 400;

/** A read-only view of an included file, with one line marked. */
export function SourceViewer({ file, text, line, name, onClose }: SourceViewerProps) {
  const target = useRef<HTMLDivElement>(null);
  const lines = text.split('\n');
  const from = Math.max(1, line - WINDOW);
  const to = Math.min(lines.length, line + WINDOW);
  useEffect(() => {
    target.current?.scrollIntoView?.({ block: 'center' });
  }, [file, line]);
  return (
    <div className="um-viewer" role="region" aria-label={`Included file ${file}`}>
      <div className="um-viewer-head">
        <b>{file}</b>
        <span className="um-note">read only{name ? `, ${name} at line ${line}` : ''}{from > 1 || to < lines.length ? `, lines ${from}-${to} of ${lines.length}` : ''}</span>
        <span className="um-grow" />
        <button type="button" aria-label={`Close ${file}`} onClick={onClose}>Close</button>
      </div>
      <div className="um-viewer-body" tabIndex={0} aria-label={`Text of ${file}`}>
        {lines.slice(from - 1, to).map((t, i) => {
          const n = from + i;
          return (
            <div key={n} ref={n === line ? target : undefined} className={`um-viewer-line${n === line ? ' um-viewer-target' : ''}`} aria-current={n === line ? 'true' : undefined}>
              <span>{n}</span>
              <span>{t}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
