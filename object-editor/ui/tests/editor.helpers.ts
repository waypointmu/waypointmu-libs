import type { EngineAPI } from '../src/api/types';
import { MockEngine } from './mock-engine';
import { resetStores, useSessions, useUi } from '../../../editor-common/ui/src/state/stores';
import { resetEditor } from '../src/state/editorStore';

/** A MockEngine with one connected session, registered in the stores. */
export async function setupEditor(): Promise<{ engine: MockEngine; sid: string }> {
  resetStores();
  resetEditor();
  const engine = new MockEngine({ scenario: 'empty' });
  useUi.getState().setEngine(engine as unknown as EngineAPI);
  const info = await engine.connect({ worldId: 'w-moon' });
  useSessions.getState().upsert({ ...info, state: 'connected' });
  return { engine, sid: info.id };
}
