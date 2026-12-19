import { Fragment } from 'react';
import type { ReactNode } from 'react';
import { Dialog } from '../../../../../editor-common/ui/src/components/dialogs/Dialog';
import source from '../../../help/umpp.md?raw';

/** `code` and **bold** in a line of text. */
function inline(text: string): ReactNode[] {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('`') && part.endsWith('`') && part.length > 1 ? <code key={i}>{part.slice(1, -1)}</code> : part.startsWith('**') && part.endsWith('**') && part.length > 4 ? <b key={i}>{part.slice(2, -2)}</b> : <Fragment key={i}>{part}</Fragment>,
  );
}

const cells = (row: string): string[] => row.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map((c) => c.trim());

/** The few Markdown forms the help page uses: headings, paragraphs, lists, indented code and tables. */
export function renderHelp(md: string): ReactNode[] {
  const lines = md.replace(/^---\n[\s\S]*?\n---\n/, '').split('\n');
  const out: ReactNode[] = [];
  let i = 0;
  const key = (): number => out.length;
  while (i < lines.length) {
    const l = lines[i];
    if (l.trim() === '') {
      i++;
    } else if (l.startsWith('## ')) {
      out.push(<h3 key={key()}>{l.slice(3)}</h3>);
      i++;
    } else if (l.startsWith('    ')) {
      const code: string[] = [];
      while (i < lines.length && (lines[i].startsWith('    ') || lines[i].trim() === '')) code.push(lines[i++].slice(4));
      out.push(<pre key={key()} className="um-help-code">{code.join('\n').replace(/\s+$/, '')}</pre>);
    } else if (l.startsWith('|')) {
      const rows: string[] = [];
      while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++]);
      const [head, , ...body] = rows;
      out.push(
        <table key={key()} className="um-help-table">
          <thead><tr>{cells(head).map((c, j) => <th key={j}>{inline(c)}</th>)}</tr></thead>
          <tbody>{body.map((r, j) => <tr key={j}>{cells(r).map((c, k) => <td key={k}>{inline(c)}</td>)}</tr>)}</tbody>
        </table>,
      );
    } else if (/^(- |\d+\. )/.test(l)) {
      const ordered = /^\d+\. /.test(l);
      const items: string[] = [];
      while (i < lines.length && /^(- |\d+\. )/.test(lines[i])) items.push(lines[i++].replace(/^(- |\d+\. )/, ''));
      const li = items.map((t, j) => <li key={j}>{inline(t)}</li>);
      out.push(ordered ? <ol key={key()}>{li}</ol> : <ul key={key()}>{li}</ul>);
    } else {
      const para: string[] = [];
      while (i < lines.length && lines[i].trim() !== '' && !/^(## |    |\||- |\d+\. )/.test(lines[i])) para.push(lines[i++]);
      out.push(<p key={key()}>{inline(para.join(' '))}</p>);
    }
  }
  return out;
}

/** What UMPP is, its syntax, and how the upload screen works. */
export function UmppHelp({ onClose }: { onClose(): void }) {
  return (
    <Dialog title="UMPP Help" onClose={onClose} wide>
      <div className="um-help" aria-label="UMPP help">{renderHelp(source)}</div>
    </Dialog>
  );
}
