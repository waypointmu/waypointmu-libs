import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import { EditorSelection } from '@codemirror/state';
import { undo } from '@codemirror/commands';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CodeEditor } from '../src/components/codeeditor/CodeEditor';
import UmppEditor from '../../../offline-editor/ui/src/components/umpp/UmppEditor';
import { collapse, expand } from '../../../editor-common/ui/src/lib/format';
import { installDomShims, pressKey } from './codeeditor.helpers';

beforeAll(installDomShims);
let hit: number | null = null;
beforeEach(() => {
  hit = null;
  vi.spyOn(EditorView.prototype, 'posAtCoords').mockImplementation(() => hit);
});
afterEach(() => {
  vi.restoreAllMocks();
  document.querySelectorAll('.cm-ctxmenu').forEach((m) => m.remove());
});

const content = (): HTMLElement => document.querySelector('.cm-content') as HTMLElement;
const viewOf = (): EditorView => EditorView.findFromDOM(document.querySelector('.cm-editor') as HTMLElement)!;
const text = (): string => viewOf().state.doc.toString();
const select = (from: number, to = from): void => act(() => viewOf().dispatch({ selection: EditorSelection.range(from, to) }));
const menu = (): HTMLElement => screen.getByRole('menu', { name: 'Editor actions' });
const rightClick = (init: MouseEventInit = {}): boolean => fireEvent.contextMenu(content(), { clientX: 10, clientY: 10, ...init });

const A = '@pemit %#=hello;@switch %0=1,{@pemit %#=one;@pemit %#=two},{@pemit %#=other}';
const B = 'think add(1, 2)';
const DOC = `${A}\n${B}\n${A}`;

describe('context menu in the attribute code editor', () => {
  it('opens on right click with ARIA roles and the standard items', () => {
    render(<CodeEditor value={DOC} />);
    rightClick();
    const m = menu();
    const names = within(m).getAllByRole('menuitem').map((i) => i.textContent);
    expect(names).toEqual(['Cut', 'Copy', 'Paste', 'Select all', 'Expand command at cursor', 'Collapse command at cursor', 'Expand all', 'Collapse all']);
    expect(within(m).getAllByRole('separator')).toHaveLength(1);
  });

  it('a right click outside the selection moves the cursor there; inside it keeps the selection', () => {
    render(<CodeEditor value={DOC} />);
    select(0, 5);
    hit = 3;
    rightClick();
    expect(viewOf().state.selection.main.empty).toBe(false);
    document.querySelectorAll('.cm-ctxmenu').forEach((x) => x.remove());
    hit = 20;
    rightClick();
    expect(viewOf().state.selection.main.head).toBe(20);
    expect(viewOf().state.selection.main.empty).toBe(true);
  });

  it('Shift + right click is left to the browser', () => {
    render(<CodeEditor value={DOC} />);
    rightClick({ shiftKey: true });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('Expand selection works on the whole lines the selection touches, nothing else', () => {
    render(<CodeEditor value={DOC} />);
    select(DOC.indexOf('\n') + 3, DOC.indexOf('\n') + 6); // inside line 2
    rightClick();
    expect(within(menu()).getByRole('menuitem', { name: 'Expand selection' })).toBeInTheDocument();
    fireEvent.click(within(menu()).getByRole('menuitem', { name: 'Expand selection' }));
    expect(text()).toBe(`${A}\n${expand(B)}\n${A}`);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('a selection that starts mid-line takes the whole line; a mid-command start takes the command', () => {
    render(<CodeEditor value={DOC} />);
    select(10, 20);
    rightClick();
    fireEvent.click(within(menu()).getByRole('menuitem', { name: 'Expand selection' }));
    expect(text()).toBe(`${expand(A)}\n${B}\n${A}`);
    // now the first command spans several lines; select inside a continuation line: all of it is collapsed
    const second = text().split('\n');
    expect(second.length).toBeGreaterThan(4);
    select(text().indexOf('\n') + 4);
    rightClick();
    fireEvent.click(within(menu()).getByRole('menuitem', { name: 'Collapse command at cursor' }));
    expect(text()).toBe(`${collapse(A)}\n${B}\n${A}`);
  });

  it('is one undo step, and keeps the selection on the same text', () => {
    render(<CodeEditor value={DOC} />);
    const start = DOC.indexOf('\n') + 1;
    select(start, start + B.length);
    rightClick();
    fireEvent.click(within(menu()).getByRole('menuitem', { name: 'Expand selection' }));
    const sel = viewOf().state.selection.main;
    expect(viewOf().state.sliceDoc(sel.from, sel.to).replace(/\s/g, '')).toBe(B.replace(/\s/g, ''));
    act(() => void undo(viewOf()));
    expect(text()).toBe(DOC);
  });

  it('Expand all / Collapse all act on the whole buffer', () => {
    render(<CodeEditor value={DOC} />);
    rightClick();
    fireEvent.click(within(menu()).getByRole('menuitem', { name: 'Expand all' }));
    expect(text()).toBe(`${expand(A)}\n${expand(B)}\n${expand(A)}`);
    rightClick();
    fireEvent.click(within(menu()).getByRole('menuitem', { name: 'Collapse all' }));
    expect(text()).toBe(`${collapse(A)}\n${collapse(B)}\n${collapse(A)}`);
  });

  it('is keyboard operable: arrows move, Enter runs, Escape closes and returns to the editor', () => {
    render(<CodeEditor value={DOC} />);
    select(0);
    rightClick();
    const m = menu();
    const first = () => document.activeElement as HTMLElement;
    // Cut is disabled (nothing selected): the first enabled item is Copy? no: Copy also needs a selection
    expect(first().textContent).toBe('Paste');
    fireEvent.keyDown(m, { key: 'ArrowDown' });
    expect(first().textContent).toBe('Select all');
    fireEvent.keyDown(m, { key: 'ArrowUp' });
    fireEvent.keyDown(m, { key: 'ArrowUp' });
    expect(first().textContent).toBe('Collapse all'); // wraps
    fireEvent.keyDown(m, { key: 'Home' });
    expect(first().textContent).toBe('Paste');
    fireEvent.keyDown(m, { key: 'End' });
    fireEvent.keyDown(m, { key: 'Enter' });
    expect(text()).toBe(`${collapse(A)}\n${collapse(B)}\n${collapse(A)}`);
    rightClick();
    fireEvent.keyDown(menu(), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(content());
  });

  it('disables the command actions on a comment or blank line, enables them on code', () => {
    render(<CodeEditor value={`@@ a comment\n\n${B}`} />);
    for (const [pos, want] of [[2, 'true'], [13, 'true'], [20, 'false']] as const) {
      select(pos);
      rightClick();
      expect(within(menu()).getByRole('menuitem', { name: 'Expand command at cursor' })).toHaveAttribute('aria-disabled', want);
      document.querySelectorAll('.cm-ctxmenu').forEach((x) => x.remove());
    }
  });

  it('read only: cut, paste and the expand actions are disabled; copy stays', () => {
    render(<CodeEditor value={DOC} readOnly />);
    select(0, 5);
    rightClick();
    const state = (n: string) => within(menu()).getByRole('menuitem', { name: n }).getAttribute('aria-disabled');
    expect([state('Cut'), state('Paste'), state('Expand selection'), state('Expand all'), state('Copy')]).toEqual(['true', 'true', 'true', 'true', 'false']);
  });

  it('Copy uses the clipboard, Paste inserts from it', async () => {
    const writeText = vi.fn(async () => undefined);
    const readText = vi.fn(async () => 'XYZ');
    Object.defineProperty(navigator, 'clipboard', { value: { writeText, readText }, configurable: true });
    render(<CodeEditor value="abc" />);
    select(0, 3);
    rightClick();
    fireEvent.click(within(menu()).getByRole('menuitem', { name: 'Copy' }));
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledWith('abc');
    select(3);
    rightClick();
    fireEvent.click(within(menu()).getByRole('menuitem', { name: 'Paste' }));
    await vi.waitFor(() => expect(text()).toBe('abcXYZ'));
  });

  it('keeps Shift-Alt-F / Shift-Alt-C for the whole buffer', () => {
    render(<CodeEditor value={DOC} />);
    pressKey(content(), 'f', { shift: true, alt: true }, 'KeyF');
    expect(text()).toBe(expand(DOC));
    pressKey(content(), 'c', { shift: true, alt: true }, 'KeyC');
    expect(text()).toBe(collapse(DOC));
  });
});

const UMPP = ['#define LONG foo(1, 2) \\', '  bar(3)', '# a comment', `${A}`, '', '\\COBRALAUNCH_USER: Root', B, '@@ keep  (  me )', ''].join('\n');
const umpp = () => render(<UmppEditor value={UMPP} onChange={() => undefined} highlight={{}} markers={[]} />);

describe('context menu in the UMPP editor', () => {
  it('Expand all only touches command lines', () => {
    umpp();
    rightClick();
    fireEvent.click(within(menu()).getByRole('menuitem', { name: 'Expand all' }));
    const out = text().split('\n');
    expect(out.slice(0, 3)).toEqual(['#define LONG foo(1, 2) \\', '  bar(3)', '# a comment']);
    expect(out).toContain('\\COBRALAUNCH_USER: Root');
    expect(out).toContain('@@ keep  (  me )');
    expect(text()).toContain(expand(A));
    expect(text()).toContain(expand(B));
  });

  it('Collapse selection over directives and comments leaves them byte for byte', () => {
    umpp();
    act(() => viewOf().dispatch({ selection: EditorSelection.range(0, UMPP.length) }));
    rightClick();
    fireEvent.click(within(menu()).getByRole('menuitem', { name: 'Collapse selection' }));
    expect(text()).toBe(['#define LONG foo(1, 2) \\', '  bar(3)', '# a comment', collapse(A), '', '\\COBRALAUNCH_USER: Root', collapse(B), '@@ keep  (  me )', ''].join('\n'));
  });

  it('is disabled on a line that is not a command', () => {
    umpp();
    select(0);
    rightClick();
    expect(within(menu()).getByRole('menuitem', { name: 'Expand command at cursor' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('Shift-Alt-F expands every command of the buffer', () => {
    umpp();
    pressKey(content(), 'f', { shift: true, alt: true }, 'KeyF');
    expect(text()).toContain(expand(A));
    expect(text().startsWith('#define LONG foo(1, 2) \\\n  bar(3)\n# a comment\n')).toBe(true);
  });
});
