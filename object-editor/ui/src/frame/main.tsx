// The object editor's screen: the editor's page inside the client's sandboxed frame.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// the order the window loaded them in, which decides ties: the app's own, then the editor
// workspace, and the code editor last
import '../styles/app.css';
import '../components/brand/theme-waypointmu.css';
import '../components/dialogs/dialog-frame.css';
import '../styles/editorworkspace.css';
import '../styles/codeeditor.css';
import { FrameApp } from './App';
import { connect } from './connect';
import type { FrameMessage, HostMessage } from './protocol';
import { installStorage } from './storage';

const storage = installStorage();

// the frame cannot reach the clipboard of the system itself: the window writes it
Object.defineProperty(navigator, 'clipboard', {
  configurable: true,
  value: {
    writeText: (text: string) => {
      post({ type: 'copy', text });
      return Promise.resolve();
    },
  },
});

function post(m: FrameMessage): void {
  // the frame has no origin and cannot name the window's: the window checks who spoke
  window.parent.postMessage({ wpmu: 1, ...m }, '*');
}

const frame = connect(post, storage, /Mac/.test(navigator.platform));

window.addEventListener('message', (e: MessageEvent) => {
  if (e.source !== window.parent) return;
  const m = e.data as (HostMessage & { wpmu?: number }) | null;
  if (m?.wpmu === 1) frame.onHost(m);
});

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <FrameApp controller={frame.controller} />
  </StrictMode>,
);
post({ type: 'ready' });
