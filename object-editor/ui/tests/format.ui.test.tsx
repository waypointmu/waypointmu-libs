import { createRef } from 'react';
import { act, render } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import { EditorSelection } from '@codemirror/state';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CodeEditor } from '../src/components/codeeditor/CodeEditor';
import type { CodeEditorHandle, CodeEditorProps } from '../src/components/codeeditor';
import { collapse, expand } from '../../../editor-common/ui/src/lib/format';
import { setStoreCompact } from '../../../editor-common/ui/src/lib/format/prefs';
import { isDirty, pack } from '../src/lib/editor/serialize';
import { getBuffer, openTarget, save, setText } from '../src/state/editorStore';
import type { MockEngine } from './mock-engine';
import { installDomShims, pressKey } from '../../../editor-common/ui/tests/codeeditor.helpers';
import { setupEditor } from './editor.helpers';

beforeAll(installDomShims);

const content = (): HTMLElement => document.querySelector('.cm-content') as HTMLElement;
const viewOf = (): EditorView => EditorView.findFromDOM(document.querySelector('.cm-editor') as HTMLElement)!;

function setup(props: Partial<CodeEditorProps> = {}) {
  const ref = createRef<CodeEditorHandle>();
  const onChange = vi.fn();
  render(<CodeEditor ref={ref} value="" onChange={onChange} {...props} />);
  return { ref, onChange };
}

const CODE = '@pemit %#=hello;@switch %0=1,{@pemit %#=one;@pemit %#=two},{@pemit %#=other}';

describe('Format / Compact in the code editor', () => {
  it('Format and Compact through the handle and the keyboard', () => {
    const { ref } = setup({ value: CODE });
    act(() => ref.current?.format());
    const expanded = ref.current?.getValue() ?? '';
    expect(expanded).toBe(expand(CODE));
    expect(expanded.split('\n').length).toBeGreaterThan(4);
    act(() => ref.current?.compact());
    expect(ref.current?.getValue()).toBe(collapse(CODE));
    pressKey(content(), 'f', { shift: true, alt: true }, 'KeyF');
    expect(ref.current?.getValue()).toBe(expanded);
    pressKey(content(), 'c', { shift: true, alt: true }, 'KeyC');
    expect(ref.current?.getValue()).toBe(CODE);
  });

  it('keeps the cursor next to the same character across a reformat', () => {
    const { ref } = setup({ value: CODE });
    const at = CODE.indexOf('two') + 2; // between "tw" and "o"
    act(() => viewOf().dispatch({ selection: { anchor: at } }));
    act(() => ref.current?.format());
    let v = viewOf();
    let head = v.state.selection.main.head;
    expect(v.state.doc.sliceString(head - 2, head + 1)).toBe('two');
    act(() => ref.current?.compact());
    v = viewOf();
    head = v.state.selection.main.head;
    expect(head).toBe(at);
  });

  it('maps a selection and reformats only the selection', () => {
    const { ref } = setup({ value: `${CODE}\n@set me=x;@set me=y` });
    const from = CODE.indexOf('@switch');
    act(() => viewOf().dispatch({ selection: EditorSelection.range(from, CODE.length) }));
    act(() => ref.current?.format());
    const text = ref.current?.getValue() ?? '';
    expect(text.endsWith('\n@set me=x;@set me=y')).toBe(true);
    expect(text).toContain('@switch %0=1,{\n');
    const sel = viewOf().state.selection.main;
    expect(viewOf().state.sliceDoc(sel.from, sel.to).startsWith('@switch')).toBe(true);
    expect(viewOf().state.sliceDoc(sel.from, sel.to).endsWith('{@pemit %#=other}')).toBe(true);
  });

  it('leaves a line it cannot parse alone, with a notice, and formats it once fixed', () => {
    const notice = vi.fn();
    const { ref } = setup({ value: 'add(1,2', onFormatNotice: notice });
    act(() => ref.current?.format());
    expect(ref.current?.getValue()).toBe('add(1,2');
    expect(notice).toHaveBeenLastCalledWith(expect.stringContaining('Left one line unchanged'));
    act(() => ref.current?.goTo(7));
    act(() => ref.current?.insertAtCursor(')'));
    act(() => ref.current?.format());
    expect(notice).toHaveBeenLastCalledWith('');
  });

  it('uses the formatOptions prop', () => {
    const { ref } = setup({ value: 'if(%0,a,b)', formatOptions: { trivialInline: 0, indent: 4, commaStyle: 'trailing' } });
    act(() => ref.current?.format());
    expect(ref.current?.getValue()).toBe('if(\n        %0,\n        a,\n        b\n    )');
  });

  it('edits made in the expanded view collapse back correctly', () => {
    const { ref } = setup({ value: CODE });
    act(() => ref.current?.format());
    // edit inside the expanded text: change "two" to "three" and add a command
    const v = viewOf();
    const t = v.state.doc.toString();
    const i = t.indexOf('two');
    act(() => v.dispatch({ changes: [{ from: i, to: i + 3, insert: 'three' }] }));
    const edited = ref.current?.getValue() ?? '';
    expect(pack('code', edited).ok && (pack('code', edited) as { raw: string }).raw).toBe(
      CODE.replace('two', 'three'),
    );
    // and formatting again is stable
    act(() => ref.current?.format());
    expect(collapse(ref.current?.getValue() ?? '')).toBe(CODE.replace('two', 'three'));
  });
});

describe('store compact (on save)', () => {
  let engine: MockEngine;
  let sid: string;
  beforeEach(async () => {
    ({ engine, sid } = await setupEditor());
    window.localStorage.clear();
  });
  afterEach(() => {
    window.localStorage.clear();
    engine.dispose();
  });

  it('pack/isDirty: off by default, normalises when on, never dirty from whitespace alone', () => {
    expect(pack('code', 'add( 1 , 2 )')).toEqual({ ok: true, raw: 'add( 1 , 2 )' });
    expect(pack('code', 'add( 1 , 2 )', true)).toEqual({ ok: true, raw: 'add(1,2)' });
    expect(pack('code', 'add(\n  1,\n  2\n)', true)).toEqual({ ok: true, raw: 'add(1,2)' });
    expect(isDirty('code', 'add( 1 , 2 )', 'add( 1 , 2 )', true)).toBe(false);
    expect(isDirty('code', 'add( 1 , 2 )', 'add( 1 , 2 )', false)).toBe(false);
    expect(isDirty('code', 'add(1,3)', 'add( 1 , 2 )', true)).toBe(true);
    expect(pack('lines', 'a b , c', true)).toEqual({ ok: true, raw: 'a b , c' });
  });

  it('saves the compact form when the option is on, the stored form otherwise', async () => {
    await openTarget(sid, '#12', 'FN_CHECKPOWER');
    setText(sid, '#12', 'FN_CHECKPOWER', 'gte( get(%!/POWER) , mul(%0, 20) )');
    await save(sid, '#12', 'FN_CHECKPOWER');
    expect(engine.game.objects.get('#12')!.attrs.FN_CHECKPOWER.value).toBe('gte( get(%!/POWER) , mul(%0, 20) )');

    setStoreCompact(true);
    setText(sid, '#12', 'FN_CHECKPOWER', 'gte( get(%!/POWER) , mul(%0, 21) )');
    expect(await save(sid, '#12', 'FN_CHECKPOWER')).toBe('saved');
    expect(engine.game.objects.get('#12')!.attrs.FN_CHECKPOWER.value).toBe('gte(get(%!/POWER),mul(%0,21))');
    expect(getBuffer(sid, '#12', 'FN_CHECKPOWER')!.dirty).toBe(false);
  });

  it('an expanded, edited buffer is stored compact', async () => {
    setStoreCompact(true);
    await openTarget(sid, '#12', 'FN_CHECKPOWER');
    setText(sid, '#12', 'FN_CHECKPOWER', expand('if(cand(a, b),think x;think y, think z)', { trivialInline: 0 }) + '');
    await save(sid, '#12', 'FN_CHECKPOWER');
    expect(engine.game.objects.get('#12')!.attrs.FN_CHECKPOWER.value).toBe('if(cand(a,b),think x;think y,think z)');
  });
});
