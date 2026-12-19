// A stand-in for the client around the editor, for the moved editor tests: the two sessions, a
// terminal with an input line and the top-bar button, Cmd-E, and the editor view with the same
// shell as the frame. The client's real entry points are tested in the client (screens.test.tsx);
// the frame's own wiring in frame.test.ts.
import { useEffect, useState } from 'react';
import { FrameApp } from '../src/frame/App';
import { parseEditCommand } from '../src/lib/editor/command';
import { runEditCommand, toggleEditorView } from '../src/lib/editor/view';
import { OBJECT_EDITOR, fgHasModule } from '../src/lib/modules';
import { useSessions, useSettings, useUi } from '../../../editor-common/ui/src/state/stores';
import { startPersistence } from '../src/state/editorStore';
import type { EngineAPI } from '../src/api/types';
import type { MockEngine } from './mock-engine';

function Terminal({ engine }: { engine: MockEngine }) {
  const [text, setText] = useState('');
  return (
    <input
      aria-label="Command input"
      className="inputline"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return;
        const sid = useSessions.getState().fg ?? '';
        engine.typed.set(sid, [...(engine.typed.get(sid) ?? []), text]);
        const cmd = parseEditCommand(text);
        if (cmd) void runEditCommand(cmd);
        else engine.sent.push({ session: sid, text });
        setText('');
      }}
    />
  );
}

export function App({ engine }: { engine: MockEngine }) {
  const view = useUi((s) => s.view);
  const canEdit = useSessions(fgHasModule(OBJECT_EDITOR));

  useEffect(() => {
    useUi.getState().setEngine(engine as unknown as EngineAPI);
    for (const s of engine.sessions.values()) useSessions.getState().upsert(s.info);
    useSettings.getState().set(engine.settings);
    const off = engine.onSession((info) => useSessions.getState().upsert(info));
    const stop = startPersistence();
    return () => {
      off();
      stop();
    };
  }, [engine]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const inInput = !!(e.target as HTMLElement | null)?.closest?.('.inputline');
      if (e.key.toLowerCase() === 'e' && !e.shiftKey && !e.altKey && (e.metaKey || (e.ctrlKey && !inInput && !e.defaultPrevented))) {
        e.preventDefault();
        toggleEditorView();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (view === 'editor') return <FrameApp controller={{ switchTo: (id) => useSessions.getState().setFg(id) }} />;
  return (
    <div className="app">
      {canEdit && (
        <button type="button" aria-label="Object Editor" onClick={() => toggleEditorView()}>
          Object Editor
        </button>
      )}
      <Terminal engine={engine} />
    </div>
  );
}
