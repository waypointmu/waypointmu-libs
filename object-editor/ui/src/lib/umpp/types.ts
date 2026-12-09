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
  /**
   * Values for this run only, by name. Each is defined before the file is read (like -D), and a
   * `#define NAME ...` met later has its body replaced by the value (a function-like macro keeps its
   * parameters; only the body is replaced). Not part of umpp.pl, apart from the -D part.
   */
  overrides?: Record<string, string>;
  /** Record where every macro is defined, undefined, tested and used (ParseResult.trace). Never changes the output. */
  trace?: boolean;
  /** The clock __DATE__, __TIME__ and __ISO_DATE__ read. Default: now. */
  now?: Date;
  /** Append the command umpp.pl always ends with ("@wait 0=@wait 0=@wait 0=think/noeval Upload Complete."). */
  trailer?: boolean;
}

/** Where something happened: a file and a line, and the #include lines that led there. */
export interface Site {
  file: string;
  line: number;
  includedFrom: { file: string; line: number }[];
}

export type DefineKind = 'source' | 'option' | 'override' | 'builtin';

/** One #define (or -D, or built-in) the run executed. */
export interface DefineEvent extends Site {
  name: string;
  /** the body that is in effect */
  value: string;
  /** the body as written, when an override replaced it */
  original?: string;
  /** parameters of a function-like macro ("x,y") */
  args?: string;
  kind: DefineKind;
  overridden?: boolean;
  /** through #pragma filepp Define */
  pragma?: boolean;
}

/** One #if / #ifdef / #ifndef / #elif the run met. */
export interface CondEvent extends Site {
  kind: 'if' | 'ifdef' | 'ifndef' | 'elif';
  arg: string;
  /** false: it was not evaluated (an earlier branch was taken, or it sits in a skipped block) */
  evaluated: boolean;
  /** the branch is taken */
  taken?: boolean;
  /** the names tested with defined()/#ifdef and whether they were defined at that moment */
  tests: { name: string; defined: boolean }[];
}

/** What the run did with its macros; only with ParseOptions.trace. */
export interface ParseTrace {
  defines: DefineEvent[];
  undefs: (Site & { name: string })[];
  conds: CondEvent[];
  /** every expansion of a macro, in order of processing */
  uses: (Site & { name: string })[];
  /** the text of each file that was read, by the name the run used for it */
  sources: Record<string, string>;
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
  trace?: ParseTrace;
}

/** What umpp.pl prints on stdout for these commands. */
export const outputText = (cmds: Command[]): string => cmds.map((c) => `${c.text}\n`).join('');

export const UPLOAD_TRAILER = '@wait 0=@wait 0=@wait 0=think/noeval Upload Complete.';
