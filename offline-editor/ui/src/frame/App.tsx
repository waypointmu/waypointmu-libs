// The screen's page: the workbench in the same shell the window gave it (.app, the font variables), and
// nothing else. Toasts and the status bar are the window's.
import { lazy, Suspense } from 'react';
import type { CSSProperties } from 'react';
import { useSettings, useUi } from '../../../../editor-common/ui/src/state/stores';
const UmppWorkbench = lazy(() => import('../components/umpp/UmppWorkbench'));

export function FrameApp() {
  const view = useUi((s) => s.view);
  const fontFamily = useSettings((s) => s.settings.fontFamily);
  const fontSize = useSettings((s) => s.settings.fontSize);
  return (
    <div className="app" style={{ '--font': fontFamily, '--font-size': `${fontSize}px` } as CSSProperties}>
      {view === 'workbench' && (
        <Suspense fallback={null}>
          <UmppWorkbench />
        </Suspense>
      )}
    </div>
  );
}
