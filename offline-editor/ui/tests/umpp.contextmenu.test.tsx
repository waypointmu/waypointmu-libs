import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import { EditorSelection } from '@codemirror/state';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import UmppEditor from '../src/components/umpp/UmppEditor';
import { collapse, expand } from '../../../editor-common/ui/src/lib/format';
import { installDomShims, pressKey } from '../../../editor-common/ui/tests/codeeditor.helpers';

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
