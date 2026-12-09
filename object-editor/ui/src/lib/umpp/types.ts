// SPDX-License-Identifier: GPL-3.0-or-later

/** Where a piece of output came from: a file and its lines, and the #include chain that led there. */
export interface Origin {
  file: string;
  /** first physical line of the command in `file` (1-based) */
  line: number;
  /** last physical line that went into it */
  endLine: number;
  /** the #include lines that brought `file` in, outermost first */
  includedFrom: { file: string; line: number }[];
}

/** One command umpp.pl would print (one line of its output). */
export interface Command {
  text: string;
  origin: Origin;
}

export type Severity = 'error' | 'warning' | 'info';

export interface Diagnostic {
  severity: Severity;
  message: string;
  file: string;
  /** physical line in `file` (0: none, e.g. a command-line problem) */
  line: number;
  includedFrom: { file: string; line: number }[];
  /** umpp.pl stopped (its Error(), or a Perl die): nothing after this was processed */
  fatal?: boolean;
}

export interface ParseOptions {
  /** Name of the base file, as umpp.pl was given it; #include "x" looks next to it first. Default "input". */
  file?: string;
  /** Read an included file by path; undefined when it does not exist or is not readable. */
  readFile?: (path: string) => string | undefined;
  /**
   * Last resort for an include nothing else found (the browser gives names, not paths): the full path
   * of a file to use, or the paths that made the name ambiguous. Not part of umpp.pl.
   */
  includeFallback?: (filename: string, fromDir: string) => { path?: string; ambiguous?: string[] } | undefined;
  /** -I dir, searched in order after the including file's own directory. */
  includePaths?: string[];
  /** -Dmacro=defn, in order. */
  defines?: Record<string, string> | [string, string][];
  /** -uf: Adam Dray's unformat mode (same as `#define USE_ADAMS_UNFORMAT`). */
  strictAdam?: boolean;
  /** -w: replace macros only where they are whole words. */
  wordBoundaries?: boolean;
  /** -b: suppress blank lines in included files. */
  blankSuppress?: boolean;
  /** -imacros file: parsed first (umpp.pl does not discard its output, whatever its help says). */
  imacros?: string[];
  /** The clock __DATE__, __TIME__ and __ISO_DATE__ read. Default: now. */
  now?: Date;
  /** Append the command umpp.pl always ends with ("@wait 0=@wait 0=@wait 0=think/noeval Upload Complete."). */
  trailer?: boolean;
}

/** One #include the run met. */
export interface IncludeUse {
  /** the name as written */
  name: string;
  /** the file that has the directive and its line */
  from: { file: string; line: number };
  /** the path it was read from; undefined when not found */
  resolved?: string;
  ambiguous?: string[];
}

export interface ParseResult {
  /** every #include met, in order */
  includes: IncludeUse[];
  commands: Command[];
  diagnostics: Diagnostic[];
  /** The macros at the end of the run. */
  defines: Record<string, string>;
  /** Argument lists of the function-like macros ("x,y"). */
  macroArgs: Record<string, string>;
  /** True when umpp.pl would have exited early. */
  fatal: boolean;
}

/** What umpp.pl prints on stdout for these commands. */
export const outputText = (cmds: Command[]): string => cmds.map((c) => `${c.text}\n`).join('');

export const UPLOAD_TRAILER = '@wait 0=@wait 0=@wait 0=think/noeval Upload Complete.';
