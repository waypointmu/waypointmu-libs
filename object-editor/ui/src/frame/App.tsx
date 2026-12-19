// The screen's page: the editor workspace in the same shell the window gave it (.app, the font
// variables), and nothing else. Toasts and the status bar are the window's.
import type { CSSProperties } from 'react';
import EditorWorkspace from '../components/editor/EditorWorkspace';
import { ControllerContext } from '../state/controller-context';
import type { Controller } from '../state/controller-context';
import { useSettings, useUi } from '../../../../editor-common/ui/src/state/stores';

/** What the screen shows when it is open but no view is: never a blank page. */
function Idle() {
  return (
    <div className="ew-idle" role="status">
      <p>
        The Object Editor opens for MU* games (CobraMUSH, PennMUSH, TinyMUX...) once the game type is known. For a relayed or
        undetected world, set Game type in its Connection settings.
      </p>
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
      </div>
    </ControllerContext.Provider>
  );
}
