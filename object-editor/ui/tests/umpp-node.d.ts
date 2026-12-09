// What the UMPP tests use of Node (fixtures, and the optional comparison with the real umpp.pl).
declare module 'node:fs' {
  export function readFileSync(path: string, encoding: 'latin1'): string;
  export function existsSync(path: string): boolean;
  export function statSync(path: string): { isDirectory(): boolean };
  export function readdirSync(path: string): string[];
}
declare module 'node:child_process' {
  export function spawnSync(
    cmd: string,
    args: string[],
    opts: { encoding: 'latin1'; timeout?: number },
  ): { stdout: string; stderr: string; status: number | null; error?: Error };
}
declare module 'node:os' {
  export function homedir(): string;
}
