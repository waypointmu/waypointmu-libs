import { useMemo } from 'react';
import { findTheme, useThemeVersion } from '../../../../editor-common/ui/src/themes';
import type { Theme } from '../../../../editor-common/ui/src/themes';
import type { RenderOptions, RenderTheme } from '../lib/runs';
import { outputAnsi } from '../../../../editor-common/ui/src/themes/outputColours';
import { useSettings } from '../../../../editor-common/ui/src/state/stores';

export function useTheme(): Theme {
  const id = useSettings((s) => s.settings.theme);
  const version = useThemeVersion((s) => s.version);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => findTheme(id), [id, version]);
}

export function useRenderTheme(): RenderTheme {
  const t = useTheme();
  const mode = useSettings((s) => s.settings.outputColours);
  return useMemo(() => ({ fg: t.fg, bg: t.bg, ansi: outputAnsi(t, mode) }), [t, mode]);
}

export function useRenderOptions(): RenderOptions {
  const boldAsBright = useSettings((s) => s.settings.boldAsBright);
  const minContrast = useSettings((s) => s.settings.minContrast);
  const linkify = useSettings((s) => s.settings.linkify);
  return useMemo(() => ({ boldAsBright, minContrast, linkify }), [boldAsBright, minContrast, linkify]);
}
