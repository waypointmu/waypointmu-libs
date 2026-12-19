// The Object Editor's EngineAPI in the frame: the edit* operations, run by the extension in the game
// (src/ops). A call the frame gives up on gets a failure with every field the result of that method has.
import { EDIT_METHODS } from '../api/types';
import type { EditCode, EditDetails } from '../api/types';
import { createFrameEngine } from '../../../../editor-common/ui/src/frame/engine';
import type { Bridge } from '../../../../editor-common/ui/src/frame/engine';

const emptyDetails = (dbref: string): EditDetails => ({
  dbref,
  name: '',
  type: '',
  owner: '',
  parent: '',
  zone: '',
  location: '',
  home: '',
  destination: '',
  pennies: null,
  created: '',
  modified: '',
  flags: [],
  flagLetters: '',
  powers: [],
  locks: [],
  contents: [],
  exits: [],
  attrCount: -1,
  names: {},
  warnings: '',
  parentChain: [],
  extra: {},
});

const place = { dbref: '', name: '', type: '', owner: '' };

/** A failure the frame makes itself, with every field a result of that method has. */
export function failure(method: string, args: unknown[], code: EditCode, error: string): unknown {
  const dbref = typeof args[0] === 'string' ? args[0] : '';
  return {
    ok: false,
    code,
    error,
    dbref,
    name: '',
    type: '',
    owner: '',
    flags: method === 'editDetails' ? [] : '',
    location: '',
    attrs: [],
    exists: false,
    value: '',
    editable: '',
    controls: 'unknown',
    known: false,
    items: [],
    flagNames: '',
    writable: 'unknown',
    reply: '',
    details: emptyDetails(dbref),
    result: 'unknown',
    raw: '',
    locked: 'unknown',
    lines: [],
    restricted: false,
    truncated: false,
    room: place,
    desc: '',
    exits: [],
    contents: [],
  };
}


export const createEditEngine = (bridge: Bridge) => createFrameEngine(bridge, { methods: EDIT_METHODS, failure: (m, a, c) => failure(m, a, c as EditCode, 'the object editor extension did not answer') });
