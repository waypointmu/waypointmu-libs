// The helpers of the neutral library's own tests (gtfparser2/gtflib/tests), and
// where the two libraries are: ../files and, unless GTFLIB says otherwise, the
// gtflib folder of the gtfparser2 version go.mod requires.
package gtftest

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/waypointmu/gtfparser2/engine"
	"github.com/waypointmu/gtfparser2/perm"
)

var (
	typed     = engine.Source{Channel: perm.Typed, Typed: true}
	admin     = engine.Source{Channel: perm.AdminFile}
	untrusted = engine.Source{Channel: perm.Server}
)

// Taken before a test changes directory.
var libDir, _ = filepath.Abs("../files")

var coreDir = func() string {
	if d := os.Getenv("GTFLIB"); d != "" {
		return d
	}
	out, err := exec.Command("go", "list", "-m", "-f", "{{.Dir}}", "github.com/waypointmu/gtfparser2").Output()
	if err != nil {
		panic("where gtfparser2 is: " + err.Error())
	}
	return filepath.Join(strings.TrimSpace(string(out)), "gtflib")
}()

func libDirs() engine.Option { return engine.WithLibDirs(coreDir, libDir) }

// start is an engine with the neutral library, then files by name.
func start(t *testing.T, modules ...string) (*engine.Engine, *host, *time.Time) {
	t.Helper()
	t.Chdir(t.TempDir())
	now := time.Date(2030, 1, 1, 12, 0, 0, 0, time.UTC)
	h := &host{}
	e := engine.New(h, libDirs(), engine.WithClock(func() time.Time { return now }))
	e.Run("/load -q "+filepath.Join(coreDir, "stdlib.tf"), engine.Source{})
	for _, m := range modules {
		e.Run("/require -q "+m, engine.Source{})
	}
	e.SetWorld("w")
	complaints(t, "loading", h.shown)
	h.shown, h.sent = nil, nil
	return e, h, &now
}

// typing is start on a host with an input line.
func typing(t *testing.T, modules ...string) (*engine.Engine, *keyboard) {
	t.Helper()
	t.Chdir(t.TempDir())
	k := &keyboard{}
	e := engine.New(k, libDirs(), engine.WithClock(func() time.Time { return time.Date(2030, 1, 1, 12, 0, 0, 0, time.UTC) }))
	e.Run("/load -q "+filepath.Join(coreDir, "stdlib.tf"), engine.Source{})
	e.Run("/completions on", engine.Source{})
	for _, m := range modules {
		e.Run("/require -q "+m, engine.Source{})
	}
	complaints(t, "loading", k.shown)
	k.shown = nil
	return e, k
}

type host struct {
	shown, sent []string
	ops         []engine.OpRequest
	worlds      []engine.WorldDef
	prompts     []string
}

func (h *host) Echo(line string) { h.shown = append(h.shown, line) }

func (h *host) Send(_, line string) bool { h.sent = append(h.sent, line); return true }

func (h *host) StartOp(r engine.OpRequest) error {
	h.ops = append(h.ops, r)
	return nil
}

func (h *host) CancelOp(int) {}

func (h *host) HasWorld(name string) bool {
	return slices.ContainsFunc(h.worlds, func(w engine.WorldDef) bool { return w.Name == name })
}

func (h *host) WorldType(name string) string {
	for _, w := range h.worlds {
		if w.Name == name {
			return w.Type
		}
	}
	return ""
}

func (h *host) WorldList() []engine.WorldDef { return h.worlds }

func (h *host) AddWorld(w engine.WorldDef) (bool, error) {
	i := slices.IndexFunc(h.worlds, func(old engine.WorldDef) bool { return old.Name == w.Name })
	if i < 0 {
		h.worlds = append(h.worlds, w)
		return false, nil
	}
	h.worlds[i] = w
	return true, nil
}

func same(t *testing.T, what string, got, want []string) {
	t.Helper()
	if !reflect.DeepEqual(got, want) {
		t.Errorf("%s: got %q, want %q", what, got, want)
	}
}

// said runs a script and returns what it showed.
func said(e *engine.Engine, h *host, script string, as engine.Source) []string {
	h.shown = nil
	e.Run(script, as)
	e.RunDue()
	return h.shown
}

func complaints(t *testing.T, when string, lines []string) {
	t.Helper()
	for _, l := range lines {
		if strings.HasPrefix(l, "% ") {
			t.Errorf("%s: %s", when, l)
		}
	}
}

type keyboard struct {
	host
	text  string
	point int
}

func (k *keyboard) InputLine() (string, int) { return k.text, k.point }

func (k *keyboard) SetInputLine(s string, p int) { k.text, k.point = s, p }

// line writes the input with "|" for the cursor.
func (k *keyboard) line() string { return k.text[:k.point] + "|" + k.text[k.point:] }

func (k *keyboard) set(line string) {
	k.point = strings.Index(line, "|")
	k.text = line[:k.point] + line[k.point+1:]
}

func press(t *testing.T, e *engine.Engine, k *keyboard, rule, before, want string, keys ...string) {
	t.Helper()
	k.set(before)
	for _, seq := range keys {
		if !e.PressKey(seq) {
			t.Errorf("%s: %q is not bound", rule, seq)
		}
	}
	if got := k.line(); got != want {
		t.Errorf("%s: %q with %q: got %q, want %q", rule, keys, before, got, want)
	}
}

var (
	withKeys    = engine.Platform{Kind: "mobile", OS: "ios"}
	withoutKeys = engine.Platform{Kind: "mobile", OS: "ios", NoKeyboard: true}
)

// bindings lists what each bound key runs.
func bindings(e *engine.Engine) []string {
	var out []string
	for _, b := range e.KeyBindings() {
		out = append(out, fmt.Sprintf("%q %q %q", b.Key, b.KeyName, b.Body))
	}
	slices.Sort(out)
	return out
}

// on loads the entry point, then files by name, in a host of platform p.
func on(t testing.TB, p engine.Platform, front string, files ...string) (*engine.Engine, *host) {
	t.Helper()
	h := &host{}
	e := engine.New(h, libDirs(), engine.WithPlatform(p))
	e.Run("/set gtf_front="+front, admin)
	e.Run("/load -q -lib cairn cairn-gtf.tf", admin)
	for _, f := range files {
		e.Run("/require -q "+f, admin)
	}
	e.RunDue()
	return e, h
}

// bound reports which of the keys have a binding.
func bound(e *engine.Engine, keys ...string) []string {
	var out []string
	for _, b := range e.KeyBindings() {
		if slices.Contains(keys, b.Key) {
			out = append(out, b.Key)
		}
	}
	slices.Sort(out)
	return out
}

type worlds struct {
	host
	open []string
	at   int
}

func (w *worlds) Sockets() ([]engine.Socket, bool) {
	var out []engine.Socket
	for i, n := range w.open {
		out = append(out, engine.Socket{World: n, Connected: true, Current: i == w.at})
	}
	return out, true
}

func (w *worlds) Foreground(name string) error {
	w.at = slices.Index(w.open, name)
	return nil
}

type dialer struct {
	worlds
	asked []string
}

func (d *dialer) Connect(r engine.ConnectRequest) error {
	d.asked = append(d.asked, fmt.Sprintf("connect %s %s %s tls=%v", r.World.Name, r.World.Host, r.World.Port, r.TLS))
	return nil
}

func (d *dialer) Disconnect(name string) (bool, error) {
	d.asked = append(d.asked, "dc "+name)
	return true, nil
}

func (d *dialer) Foreground(name string) error {
	d.asked = append(d.asked, "fg "+name)
	return d.worlds.Foreground(name)
}
