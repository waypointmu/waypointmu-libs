// Starts a screen's page inside the client's sandboxed frame: storage, the clipboard the frame cannot reach,
// the messages between the page and the window, and the first render. Each screen brings its own
// connect (what opening it means) and its own root component.
import { StrictMode } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { FrameMessage, HostMessage } from './protocol';
import { installStorage } from './storage';
import type { FrameStorage } from './storage';

export function bootFrame<C>(
  connect: (post: (m: FrameMessage) => void, storage: FrameStorage, mac: boolean) => { onHost(m: HostMessage): void; controller: C },
  render: (controller: C) => ReactNode,
): void {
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

  createRoot(document.getElementById('root') as HTMLElement).render(<StrictMode>{render(frame.controller)}</StrictMode>);
  post({ type: 'ready' });
}
