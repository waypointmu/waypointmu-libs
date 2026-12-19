// The window's side of the screen protocol over the test mock game, for screenshots (shots.mjs):
// the built page is framed with the same sandbox the client uses.
import { MockGame } from '../tests/mock-game';
import { DEFAULT_SETTINGS } from '../src/api/types';
import { waypointmu } from '../../../editor-common/ui/src/themes/builtin';

declare const PAGE: string;
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'";
const game = new MockGame();
const world = (id: string, name: string, worldId: string) => ({
  id, name, host: 'mush.example.com', port: 4201, tls: false, state: 'connected', startedAt: 0, firstSeq: 0, lastSeq: 0,
  unread: 0, attached: 1, remoteEcho: false, via: 'direct', worldId, gameType: 'pennmush', gameFamily: 'mush',
});
const ops: Record<string, string> = {
  editFetchObject: 'fetchObject', editFetchAttr: 'fetchAttr', editSaveAttr: 'saveAttr', editResolve: 'resolve',
  editControls: 'controls', editAttrInfo: 'attrInfo', editDetails: 'details', editListFlags: 'listFlags',
  editListPowers: 'listPowers', editNearby: 'nearby', editSearchRooms: 'searchRooms', editExamine: 'examine',
};

const frame = document.createElement('iframe');
frame.setAttribute('sandbox', 'allow-scripts allow-forms');
frame.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="${CSP}">\n${PAGE}`;
const post = (m: object) => frame.contentWindow?.postMessage({ wpmu: 1, ...m }, '*');
addEventListener('message', async (e) => {
  if (e.source !== frame.contentWindow || e.data?.wpmu !== 1) return;
  const m = e.data;
  if (m.type === 'ready') {
    post({
      type: 'state', worlds: [world('a', 'Hogwarts MUSH', '1'), world('b', 'Moon Base Alpha', '2')], fg: 'a',
      settings: DEFAULT_SETTINGS, theme: waypointmu, visible: true,
    });
  } else if (m.type === 'send' && m.data.t === 'hello') {
    post({ type: 'message', world: m.world, data: { t: 'hello', storage: {} } });
    if (m.world === 'a') post({ type: 'message', world: 'a', data: { t: 'open', arg: '#12/FN_CHECKPOWER' } });
  } else if (m.type === 'send' && m.data.t === 'call') {
    const fn = (game as unknown as Record<string, (...a: unknown[]) => unknown>)[ops[m.data.method]];
    const result = fn ? await fn.apply(game, m.data.args) : { ok: false, error: 'not in the mock' };
    post({ type: 'message', world: m.world, data: { t: 'result', id: m.data.id, result } });
  }
});
document.body.appendChild(frame);
