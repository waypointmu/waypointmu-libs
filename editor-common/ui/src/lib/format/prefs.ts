import type { FormatOptions } from './options';

const COMPACT_KEY = 'squat.editor.storeCompact';
const OPTIONS_KEY = 'squat.editor.formatOptions';

/** "Store compact": save the normalised single-line form (whitespace the game ignores removed). */
export function getStoreCompact(): boolean {
  try {
    return localStorage.getItem(COMPACT_KEY) === '1';
  } catch {
    return false;
  }
}

export function setStoreCompact(v: boolean): void {
  try {
    localStorage.setItem(COMPACT_KEY, v ? '1' : '0');
  } catch {
    /* ignore */
  }
}

/** Formatter options the user saved (JSON in localStorage); anything invalid is ignored. */
export function getFormatOptions(): FormatOptions {
  try {
    const raw = JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? '{}') as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return raw as FormatOptions;
  } catch {
    return {};
  }
}

export function setFormatOptions(o: FormatOptions): void {
  try {
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(o));
  } catch {
    /* ignore */
  }
}
