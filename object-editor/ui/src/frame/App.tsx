// The screen's page: the editor workspace in the same shell the window gave it (.app, the font
// variables), and nothing else. Toasts and the status bar are the window's.
import { lazy, Suspense } from 'react';
import type { CSSProperties } from 'react';
import EditorWorkspace from '../components/editor/EditorWorkspace';
const UmppWorkbench = lazy(() => import('../components/umpp/UmppWorkbench'));
import { ControllerContext } from '../state/controller-context';
import type { Controller } from '../state/controller-context';
import { useSessions, useSettings, useUi } from '../state/stores';
import { pickCodeSession } from '../lib/editor/view';

/** What the screen shows when it is open but no view is: never a blank page. */
function Idle() {
  const sid = useSessions(pickCodeSession);
  return (
    <div className="um-idle" role="status">
      <p>
        The Object Editor opens for MU* games (CobraMUSH, PennMUSH, TinyMUX...) once the game type is known. For a relayed or
        undetected world, set Game type in its Connection settings.
      </p>
      <p>The Offline Code Editor works for any world: edit mushcode files, check them and upload them.</p>
      <button type="button" disabled={!sid} onClick={() => useUi.getState().setView('umpp')}>
        Open the Offline Code Editor
      </button>
      {!sid && <p className="um-note">Open a world first: the code is uploaded to the world in front.</p>}
    </div>
  );
}

export function FrameApp({ controller }: { controller: Controller }) {
  const view = useUi((s) => s.view);
  const fontFamily = useSettings((s) => s.settings.fontFamily);
  const fontSize = useSettings((s) => s.settings.fontSize);
  return (
    <ControllerContext.Provider value={controller}>
      <div className="app" style={{ '--font': fontFamily, '--font-size': `${fontSize}px` } as CSSProperties}>
        {view === 'terminal' && <Idle />}
        {view === 'editor' && <EditorWorkspace />}
        {view === 'umpp' && (
          <Suspense fallback={null}>
            <UmppWorkbench />
          </Suspense>
        )}
      </div>
    </ControllerContext.Provider>
  );
}
