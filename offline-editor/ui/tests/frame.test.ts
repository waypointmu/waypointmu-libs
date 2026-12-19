// The Offline Code Editor's side of the frame protocol: what opening it means, with or without a world,
// and what leaving it tells the window (the shared wiring is tested in object-editor and editor-common).
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { connect } from '../src/frame/connect';
import type { FrameMessage, HostState } from '../../../editor-common/ui/src/frame/protocol';
import { FrameStorage } from '../../../editor-common/ui/src/frame/storage';
import { resetStores, useUi } from '../../../editor-common/ui/src/state/stores';
import { waypointmu } from '../../../editor-common/ui/src/themes';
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

let sent: FrameMessage[];
let frame: ReturnType<typeof connect>;

beforeEach(() => {
  resetStores();
  sent = [];
  frame = connect((m) => sent.push(m), new FrameStorage(), true);
});
afterEach(() => frame.dispose());

describe('frame wiring of the workbench', () => {
  it('greets every world and the client itself, and shows nothing until it is opened', () => {
    act(() => frame.onHost(state()));
    expect(sent.filter((m) => m.type === 'send')).toEqual([
      { type: 'send', world: 'a', data: { t: 'hello' } },
      { type: 'send', world: 'b', data: { t: 'hello' } },
      { type: 'send', world: '', data: { t: 'hello' } },
    ]);
    act(() => frame.onHost({ type: 'message', world: 'b', data: { t: 'hello', storage: {} } }));
    expect(useUi.getState().view).toBe('terminal');
  });

  it('"open" shows the workbench with no world at all', () => {
    act(() => frame.onHost(state({ worlds: [], fg: null as never })));
    act(() => frame.onHost({ type: 'message', world: '', data: { t: 'hello', storage: {} } }));
    act(() => frame.onHost({ type: 'message', world: '', data: { t: 'open', arg: '--offline' } }));
    expect(useUi.getState().view).toBe('workbench');
  });

  it('"open" shows the workbench over a world (Tools > Offline Code Editor), not an object', () => {
    act(() => frame.onHost(state()));
    act(() => frame.onHost({ type: 'message', world: 'b', data: { t: 'hello', storage: {} } }));
    act(() => frame.onHost({ type: 'message', world: 'b', data: { t: 'open', arg: '--offline' } }));
    expect(useUi.getState().view).toBe('workbench');
  });

  it('works in a world whose game type is unknown (a relayed one): no MU* warning', () => {
    const unknown = { ...world('c', '3'), gameType: undefined, gameFamily: undefined } as SessionInfo;
    act(() => frame.onHost(state({ worlds: [unknown], fg: 'c' })));
    act(() => frame.onHost({ type: 'message', world: 'c', data: { t: 'hello', storage: {} } }));
    act(() => frame.onHost({ type: 'message', world: 'c', data: { t: 'open', arg: '--offline' } }));
    expect(useUi.getState().view).toBe('workbench');
    expect(useUi.getState().toasts.some((t) => /MU\*/.test(t.text))).toBe(false);
  });

  it('tells the window when the workbench is left (Back), and not when the window hid it', () => {
    act(() => frame.onHost(state()));
    act(() => frame.onHost({ type: 'message', world: 'b', data: { t: 'hello', storage: {} } }));
    act(() => frame.onHost({ type: 'message', world: 'b', data: { t: 'open', arg: '' } }));
    act(() => useUi.getState().setView('terminal'));
    expect(sent.filter((m) => m.type === 'close')).toHaveLength(1);
    act(() => frame.onHost({ type: 'message', world: 'b', data: { t: 'open', arg: '' } }));
    sent.length = 0;
    act(() => frame.onHost(state({ visible: false })));
    expect(sent.filter((m) => m.type === 'close')).toHaveLength(0);
  });

  it('carries a call to the extension and settles with its result', async () => {
    act(() => frame.onHost(state()));
    const engine = useUi.getState().engine as unknown as { umppCapabilities(s: string): Promise<{ ok: boolean }> };
    const p = engine.umppCapabilities('a');
    const call = sent.find((m) => m.type === 'send' && (m.data as { t: string }).t === 'call') as { world: string; data: { id: number } };
    act(() => frame.onHost({ type: 'message', world: call.world, data: { t: 'result', id: call.data.id, result: { ok: true } } }));
    expect(await p).toEqual({ ok: true });
  });
});
