// The screen's page: the editor workspace in the same shell the window gave it (.app, the font
// variables), and nothing else. Toasts and the status bar are the window's.
import type { CSSProperties } from 'react';
import EditorWorkspace from '../components/editor/EditorWorkspace';
import { ControllerContext } from '../state/controller-context';
import type { Controller } from '../state/controller-context';
import { useSettings, useUi } from '../state/stores';

export function FrameApp({ controller }: { controller: Controller }) {
  const view = useUi((s) => s.view);
  const fontFamily = useSettings((s) => s.settings.fontFamily);
  const fontSize = useSettings((s) => s.settings.fontSize);
  return (
    <ControllerContext.Provider value={controller}>
      <div className="app" style={{ '--font': fontFamily, '--font-size': `${fontSize}px` } as CSSProperties}>
        {view === 'editor' && <EditorWorkspace />}
      </div>
    </ControllerContext.Provider>
  );
}
