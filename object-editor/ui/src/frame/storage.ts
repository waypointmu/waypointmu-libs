// The frame has no origin of its own, so the browser gives it no storage. The editor keeps its
// drafts, tabs and preferences in localStorage as before: this stands in for it, filled from each
// world's extension storage when the world says hello, and written back there.
import { worldKey } from '../lib/worldkey';
import type { SessionInfo } from '../api/types';

export type StoreWriter = (key: string, value: string | null) => void;

export class FrameStorage implements Storage {
  private data = new Map<string, string>();
  writer: StoreWriter = () => {};

  get length(): number {
    return this.data.size;
  }
  key(i: number): string | null {
    return [...this.data.keys()][i] ?? null;
  }
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    const v = String(value);
    if (this.data.get(key) === v) return;
    this.data.set(key, v);
    this.writer(key, v);
  }
  removeItem(key: string): void {
    if (this.data.delete(key)) this.writer(key, null);
  }
  clear(): void {
    for (const k of [...this.data.keys()]) this.removeItem(k);
  }
  /** What a world's extension kept. Newer values already here (typed since) are not overwritten. */
  load(values: Record<string, string>): void {
    for (const [k, v] of Object.entries(values)) if (!this.data.has(k)) this.data.set(k, v);
  }
}

/**
 * The worlds that keep a key: the ones whose world key it names ("squat.editor.v1.w-<id>"), or every
 * world for a preference that belongs to none (line wrapping, dialog sizes).
 */
export function worldsFor(key: string, sessions: SessionInfo[]): string[] {
  const named = sessions.filter((s) => key.endsWith(`.${worldKey(s)}`));
  if (named.length > 0) return [named[0].id];
  return /\.(w-|h-)/.test(key) ? [] : sessions.map((s) => s.id);
}

export function installStorage(): FrameStorage {
  const storage = new FrameStorage();
  Object.defineProperty(window, 'localStorage', { value: storage, configurable: true });
  return storage;
}
