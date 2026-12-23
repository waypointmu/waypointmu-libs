// Output colours, as in the client (waypointmu-ui-common src/themes/outputColours.ts, the source of truth): the game's colours 0-15 are
// the standard palette unless the player chose "Theme palette"; a theme does not recolour game text. The host sends the mode in settings.
import type { Theme } from './schema';

export const STANDARD_ANSI: readonly string[] = [
  '#000000', '#cd0000', '#00cd00', '#cdcd00', '#0000ee', '#cd00cd', '#00cdcd', '#e5e5e5',
  '#7f7f7f', '#ff0000', '#00ff00', '#ffff00', '#5c5cff', '#ff00ff', '#00ffff', '#ffffff',
];

/** The 16 colours of the game's indices 0-15 for a mode ('game' | 'theme' | 'game-readable'; anything else is 'game'). */
export const outputAnsi = (theme: Pick<Theme, 'ansi'>, mode: unknown): readonly string[] => (mode === 'theme' ? theme.ansi : STANDARD_ANSI);
