/** Options for the softcode formatter. See object-editor/FORMAT.md for the rules behind each one. */
export interface FormatOptions {
  /** Spaces per indent level (>= 1: every continuation line must start with whitespace). Default 2. */
  indent?: number;
  /** A construct whose single-line form would pass this column is broken. Default 80. */
  maxWidth?: number;
  /** Functions that always put their arguments on separate lines (case-insensitive). */
  alwaysBreak?: readonly string[];
  /** `leading`: `,arg` starts the line (default). `trailing`: `arg,` ends it. */
  commaStyle?: 'leading' | 'trailing';
  /** Where `;` goes when commands are split: end of the line (default) or start of the next. */
  semicolonStyle?: 'trailing' | 'leading';
  /** A call nested at least this many calls deep is broken when it is wider than breakMinWidth. Default 3. */
  breakDepth?: number;
  /** Width below which depth / argument-count never force a break. Default 60. */
  breakMinWidth?: number;
  /** A call with more arguments than this is broken when it is wider than breakMinWidth. Default 6. */
  maxInlineArgs?: number;
  /** An always-break call whose arguments are all plain text and which is this narrow stays inline. 0 = never. Default 24. */
  trivialInline?: number;
  /** Split `;`-separated commands onto lines: `auto` (only when the value looks like a command list), `always`, `never`. */
  semicolons?: 'auto' | 'always' | 'never';
  /**
   * Drop whitespace the game itself ignores (around the commas and parentheses of known functions,
   * after `;` and after a `$`-pattern's colon, around `=` and `,` of @switch-like commands). With
   * false nothing is ever deleted, only newlines are inserted.
   */
  normalize?: boolean;
}

export type ResolvedOptions = Required<Omit<FormatOptions, 'alwaysBreak'>> & { alwaysBreak: ReadonlySet<string> };

/**
 * Chosen from how real softcode (~/mush/softcode/code) is laid out by hand: conditionals and
 * selectors carry the branching logic, so each branch gets a line.
 */
export const DEFAULT_ALWAYS_BREAK: readonly string[] = [
  'if',
  'ifelse',
  'switch',
  'switchall',
  'case',
  'caseall',
  'reswitch',
  'reswitchi',
  'reswitchall',
  'reswitchalli',
];

export function resolveOptions(o: FormatOptions = {}): ResolvedOptions {
  const num = (v: number | undefined, d: number, min: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.floor(v)) : d;
  return {
    indent: num(o.indent, 2, 1),
    maxWidth: num(o.maxWidth, 80, 10),
    alwaysBreak: new Set((o.alwaysBreak ?? DEFAULT_ALWAYS_BREAK).map((s) => s.toLowerCase())),
    commaStyle: o.commaStyle === 'trailing' ? 'trailing' : 'leading',
    semicolonStyle: o.semicolonStyle === 'leading' ? 'leading' : 'trailing',
    breakDepth: num(o.breakDepth, 3, 1),
    breakMinWidth: num(o.breakMinWidth, 60, 0),
    maxInlineArgs: num(o.maxInlineArgs, 6, 1),
    trivialInline: num(o.trivialInline, 24, 0),
    semicolons: o.semicolons === 'always' || o.semicolons === 'never' ? o.semicolons : 'auto',
    normalize: o.normalize !== false,
  };
}
