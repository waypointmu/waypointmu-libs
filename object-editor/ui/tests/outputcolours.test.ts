import { describe, expect, it } from 'vitest';
import { STANDARD_ANSI, outputAnsi } from '../../../editor-common/ui/src/themes/outputColours';
import { dark } from '../../../editor-common/ui/src/themes';

describe('the Object Editor paints game colours like the client', () => {
  it('the standard palette by default and in "fix unreadable"; the theme palette only on request', () => {
    expect(outputAnsi(dark, undefined)).toEqual(STANDARD_ANSI);
    expect(outputAnsi(dark, 'game')).toEqual(STANDARD_ANSI);
    expect(outputAnsi(dark, 'game-readable')).toEqual(STANDARD_ANSI);
    expect(outputAnsi(dark, 'theme')).toEqual(dark.ansi);
    expect(STANDARD_ANSI[1]).toBe('#cd0000');
  });
});
