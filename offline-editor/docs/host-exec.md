# Host capabilities the offline code editor assumes (for the engine side)

The offline code editor is a client-level, official package (kind `extension`, signed `waypointmu/*`).
Its **page** (the iframe) stays sandboxed with no network and no files, because it renders
untrusted game text. Everything privileged happens in the script side (`entry.ts`, `src/ops/upload.ts`)
and the page asks over the message channel (`call` messages, methods `umpp*`). This file is the
contract between that script and the engine. Names below are what the package calls today; the
engine agent may change them if this file is updated to match.

## Names the package uses

| Need | API the script calls | Permission string | Used by |
|---|---|---|---|
| Profiles file `~/.wpmu/objedit/profiles.json` | `wpmu.fs.read(path)`, `wpmu.fs.write(path, text)` with a path starting `~/.wpmu/objedit/` (or the client's expansion of it) | `fs:read:~/.wpmu/objedit`, `fs:write:~/.wpmu/objedit` through `wpmu.perm.request(cap, reason)` | profiles, set-aside copy `profiles.corrupt-<ms>.json` |
| Read an included file | `wpmu.fs.read(absolutePath)` | `fs:read:<dir of the file>` (asked once per folder) | `#include` |
| Run cobralaunch | `wpmu.exec.run({path, args, stdin, cwd, timeoutMs}) -> Promise<{exitCode, stdout, stderr, timedOut}>` | `exec:<absolute path>` via `wpmu.perm.request('exec:/path', reason)` | mode 1 |
| Log in again | `wpmu.session.reconnect({login: {user, password}}) -> Promise<void>` (closes, connects, sends the login, resolves when logged in or rejects) | `session:reconnect` (client-level only) | mode 3 |
| Other worlds | `wpmu.sessions.get(id)` returning an object with `capture(cmds, opts)` | `worlds:all` | multi-world upload (the screen already has world tabs; each world's call goes to that world's session) |

All are optional for the package: each missing one is reported by `umppCapabilities` and the matching mode says "not available in this client yet" without failing anything else.

## 1. `wpmu.exec` (launching the user's launcher)

Design (the existing design doc 03 lists a `process` capability; this is its gated form):

* API: `wpmu.exec.run(spec)`; `spec = {path: string (absolute), args: string[], stdin?: string, cwd?: string, timeoutMs: number}`; resolves `{exitCode, stdout, stderr, timedOut}`; rejects `PermissionError` when not allowed. No shell: `path` is executed directly with `args` (never `sh -c`), environment empty except `PATH`, `HOME`.
* Permission `exec:<absolute path>`: one grant per program path, **stored per package and per path** (never a pattern), shown to the user as "Allow Object Editor to run /games/c/cobralaunch?" with the arguments pattern of the first call; user must click Allow (a deny is remembered for the session). The request is made only after a user action in the editor (pressing Start upload).
* Path rules: absolute, no `..`, resolved with symlinks, must be an executable regular file, not world-writable, and its directory not world-writable. The path in a grant is compared after resolution; a changed file hash (or mtime+size) invalidates the grant.
* Limits: stdout+stderr capped (1 MiB), runtime capped by `timeoutMs` (max 10 min) with SIGTERM then SIGKILL, one run at a time per package, argv/stdin size caps. Never available to pushed/unsigned packages; the manifest of the editor lists `exec` as a requestable permission, not a granted one.
* Audit: every run is logged by the client (path, args, user-visible reason), never the stdin.
* Security review: arbitrary command execution is the risk. Mitigations: explicit per-path consent; page cannot call it (only the signed script, which validates `spec.path` is absolute and takes it only from the profile the user edited); no shell; capped output; the profile's path is user data, so a tampered `profiles.json` can name another program but still needs a consent prompt for that exact path, which the user sees. Residual risk: a user who allows a malicious path.

### Go patch proposal (not applied; `lang/js`, per `api_session.go` / `api.go` patterns)

```go
// lang/js/api_exec.go
var execAPI = []APIEntry{{"exec.run", Async, []string{"spec"}}}

func init() { API = append(API, execAPI...) }

func init() {
	asyncFns["exec.run"] = func(r *Realm, a args, done func(any, error)) {
		spec, err := parseExecSpec(a.obj(0)) // path abs, args []string, stdin, cwd, timeoutMs
		if err != nil { done(nil, err); return }
		cap := "exec:" + spec.Path
		if !r.may(cap) { done(nil, r.refusal(cap)); return } // consent was recorded by wpmu.perm.request
		real, err := resolveExecutable(spec.Path) // EvalSymlinks, regular file, not group/world-writable
		if err != nil { done(nil, err); return }
		store.Run(store.Async{Loop: r.rt.rs.o.Loop, Src: r.rt.rs.o.Src}, func() (execResult, error) {
			ctx, cancel := context.WithTimeout(context.Background(), capTimeout(spec.TimeoutMs))
			defer cancel()
			cmd := exec.CommandContext(ctx, real, spec.Args...)
			cmd.Dir, cmd.Env = spec.Cwd, minimalEnv()
			cmd.Stdin = strings.NewReader(spec.Stdin)
			var out, errb limitedBuffer // 1 MiB each
			cmd.Stdout, cmd.Stderr = &out, &errb
			err := cmd.Run()
			return execResult{ExitCode: exitCode(err), Stdout: out.String(), Stderr: errb.String(), TimedOut: ctx.Err() != nil}, nil
		}, func(v execResult, err error) { done(v, err) })
	}
}
```
plus `perm`: accept `exec:<path>` as a requestable capability (never implicit), types in `wpmu-exec.d.ts`.

## 2. `wpmu.session.reconnect`

`reconnect({login: {user, password}})`: end the session's connection, connect again to the same world with the login template **replaced** by `login` (so the password is never put in the world's saved settings), wait for the login to succeed (the client's own login detection or a timeout), then resolve; the session keeps its id, history and the editor's extension realm (the realm is per world and survives; the package calls `editor.forget(world)` on the `connect` event). Rejects with a text that does not repeat the password. Permission `session:reconnect`, granted only to client-level packages, and only after a user action. The password must not be echoed to the session's history or log.

## 3. Files (`~/.wpmu/objedit`)

The fs capability for a folder outside the package's own: `fs:read:<dir>` / `fs:write:<dir>`; `~` expands to the user's home. The package writes `profiles.json` (JSON, contains optional passwords) and `profiles.corrupt-*.json`. Please create the folder with mode 0700 and write files 0600.

## 4. Multi-world

`wpmu.sessions.get(id).capture` with the same semantics as `wpmu.session.capture` for the id the screen names. The editor's UI already sends each call to a world's own extension, so a client-level editor with one realm per world needs nothing more; a single client-wide realm needs `get(id)`.
