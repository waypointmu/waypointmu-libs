// The frame's side of the screen protocol: what the host window says fills the editor's stores,
// storage comes from and goes back to each world's extension, operations travel as calls, and the
// window's shortcuts are asked for.
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { connect } from '../src/frame/connect';
import { createEditEngine } from '../src/frame/editEngine';
import { appKey } from '../src/frame/keys';
import type { FrameMessage, HostState } from '../src/frame/protocol';
import { FrameStorage, worldsFor } from '../src/frame/storage';
import { resetEditor } from '../src/state/editorStore';
import { resetStores, useSessions, useUi } from '../src/state/stores';
import { waypointmu } from '../src/themes';
import { DEFAULT_SETTINGS } from '../src/api/types';
import type { SessionInfo } from '../src/api/types';

const world = (id: string, worldId: string): SessionInfo => ({
  id, name: id, host: 'h', port: 1, tls: false, state: 'connected', startedAt: 0, firstSeq: 0, lastSeq: 0,
  unread: 0, attached: 1, remoteEcho: false, via: 'direct', worldId, gameType: 'pennmush', gameFamily: 'mush',
});
const state = (over: Partial<HostState> = {}): { type: 'state' } & HostState => ({
  type: 'state', worlds: [world('a', '1'), world('b', '2')], fg: 'b', settings: DEFAULT_SETTINGS, theme: waypointmu,
  visible: true, ...over,
});

let storage: FrameStorage;
let sent: FrameMessage[];
let frame: ReturnType<typeof connect>;
const of = (type: string) => sent.filter((m) => m.type === type);

beforeEach(() => {
  resetStores();
  resetEditor();
  sent = [];
  storage = new FrameStorage();
  frame = connect((m) => sent.push(m), storage, true);
});
afterEach(() => frame.dispose());

describe('frame wiring', () => {
  it('shows a world only once its extension has handed over its storage, then enters the editor', () => {
    act(() => frame.onHost(state()));
    expect(of('send')).toEqual([
      { type: 'send', world: 'a', data: { t: 'hello' } },
      { type: 'send', world: 'b', data: { t: 'hello' } },
      // and the client itself, for the Offline Code Editor, which needs no world
      { type: 'send', world: '', data: { t: 'hello' } },
    ]);
    expect(useSessions.getState().order).toEqual([]);
    expect(useUi.getState().view).toBe('terminal');
    act(() => frame.onHost({ type: 'message', world: 'b', data: { t: 'hello', storage: { 'squat.editor.wrap': '1' } } }));
    expect(useSessions.getState().order).toEqual(['b']);
    expect(useSessions.getState().fg).toBe('b');
    expect(useUi.getState().view).toBe('editor');
    expect(storage.getItem('squat.editor.wrap')).toBe('1');
    expect(document.documentElement.dataset.theme).toBe('waypointmu');
    expect(document.documentElement.style.getPropertyValue('--bg')).toBe(waypointmu.bg);
  });

  it('"/objedit --offline" opens the mushcode screen with no world at all', () => {
    act(() => frame.onHost(state({ worlds: [], fg: null as never })));
    act(() => frame.onHost({ type: 'message', world: '', data: { t: 'hello', storage: {} } }));
    act(() => frame.onHost({ type: 'message', world: '', data: { t: 'open', arg: '--offline' } }));
    expect(useUi.getState().view).toBe('umpp');
  });

  it('"/objedit --offline" opens the mushcode screen (Tools > Offline Code Editor), not an object', () => {
    act(() => frame.onHost(state()));
    act(() => frame.onHost({ type: 'message', world: 'b', data: { t: 'hello', storage: {} } }));
    act(() => frame.onHost({ type: 'message', world: 'b', data: { t: 'open', arg: '--offline' } }));
    expect(useUi.getState().view).toBe('umpp');
  });

  it('"/objedit --offline" works in a world whose game type is unknown (a relayed one): no MU* warning', () => {
    const unknown = { ...world('c', '3'), gameType: undefined, gameFamily: undefined } as SessionInfo;
    act(() => frame.onHost(state({ worlds: [unknown], fg: 'c' })));
    act(() => frame.onHost({ type: 'message', world: 'c', data: { t: 'hello', storage: {} } }));
    act(() => frame.onHost({ type: 'message', world: 'c', data: { t: 'open', arg: '--offline' } }));
    expect(useUi.getState().view).toBe('umpp');
    expect(useUi.getState().toasts.some((t) => /MU\*/.test(t.text))).toBe(false);
  });

  it('writes storage back to the world a key names, and preferences to every world', () => {
    act(() => frame.onHost(state()));
    sent.length = 0;
    storage.setItem('squat.editor.v1.w-2', 'x');
    expect(sent).toEqual([{ type: 'send', world: 'b', data: { t: 'store', key: 'squat.editor.v1.w-2', value: 'x' } }]);
    sent.length = 0;
    storage.setItem('squat.editor.wrap', '1');
    expect(of('send').map((m) => (m as { world: string }).world)).toEqual(['a', 'b']);
    expect(worldsFor('squat.editor.v1.w-9', state().worlds)).toEqual([]);
  });

  it('tells the window when the editor leaves, and not when the window asked for it', () => {
    act(() => frame.onHost(state()));
    act(() => frame.onHost({ type: 'message', world: 'b', data: { t: 'hello', storage: {} } }));
    act(() => useUi.getState().setView('terminal'));
    expect(of('close')).toHaveLength(1);
    act(() => frame.onHost(state()));
    expect(useUi.getState().view).toBe('editor');
    act(() => frame.onHost(state({ visible: false })));
    expect(useUi.getState().view).toBe('terminal');
    expect(of('close')).toHaveLength(1);
  });

  it('passes toasts and dialogs to the window, and switches worlds through it', () => {
    act(() => useUi.getState().toast('warn', 'careful'));
    act(() => useUi.getState().openDialog('worlds'));
    frame.controller.switchTo('a');
    expect(sent).toEqual([
      { type: 'toast', level: 'warn', text: 'careful' },
      { type: 'action', name: 'worlds' },
      { type: 'switch', world: 'a' },
    ]);
  });

  it('an operation is a call to the world and its answer settles it', async () => {
    const out: unknown[] = [];
    const engine = createEditEngine({ send: (w, d) => out.push([w, d]), saveSettings: () => {} });
    const p = engine.api.editResolve('a', 'me');
    expect(out).toEqual([['a', { t: 'call', id: 1, method: 'editResolve', args: ['me'] }]]);
    engine.settle(1, { ok: true, dbref: '#1', name: 'One' });
    expect(await p).toEqual({ ok: true, dbref: '#1', name: 'One' });
  });

  it("asks the window for its shortcuts, keeping the editor's own keys", () => {
    const k = (key: string, over: KeyboardEventInit = {}) =>
      appKey(new KeyboardEvent('keydown', { key, cancelable: true, ...over }), true);
    expect(k('e', { metaKey: true })).toEqual({ name: 'toggle' });
    expect(k('3', { altKey: true, code: 'Digit3' })).toEqual({ name: 'world', index: 2 });
    expect(k('Tab', { ctrlKey: true, shiftKey: true })).toEqual({ name: 'previous-world' });
    expect(k(',', { metaKey: true })).toEqual({ name: 'settings' });
    expect(k('F1')).toEqual({ name: 'help' });
    for (const own of ['s', 'w', 't', 'p', '1']) expect(k(own, { metaKey: true }), own).toBeNull();
    expect(k('Escape')).toBeNull();
  });
});
