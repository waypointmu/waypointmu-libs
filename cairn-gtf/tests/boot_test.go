// Start-up, the relay commands and the world windows (spec/50-cairn-boot.md).
// The client's commands and functions are macros here.
package gtftest

import (
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/waypointmu/gtfparser2/engine"
	"github.com/waypointmu/gtfparser2/lang"
)

// hostStubs stands in for WaypointMU: each command says how it was called.
var hostStubs = []string{
	`/def wpstate = /echo - wpstate %*`,
	`/def wpmu_boot = /echo - wpmu_boot %*%; /if ({1} =~ "startup") /load -q user.tf%; /endif%; ` +
		`/if ({1} =~ "done") /@trigger -hGTF_BOOT_DONE%; /endif`,
	`/def ext = /echo - ext %*`,
	`/def winnav = /echo - winnav %*`,
	`/def lib = /echo - lib %*%; /if ({1} =~ "offer" & settle) /eval /$$[substr({2}, 2)]%; /endif%; ` +
		`/if ({1} =~ "check") /eval /$$[substr({2}, 2)] %%{updates}%; /endif`,
	`/def lib_missing = /result missing`,
	`/def lib_autoupdate = /result {1} =~ "a" ? "on" : {1} =~ "off" ? "off" : "ask"`,
	"/set settle=1",
}

// boot loads cairn-gtf.tf for a front end in a client with the stubs, after
// setup; user is the person's startup file.
func boot(t *testing.T, front, user string, setup ...string) (*engine.Engine, *host) {
	t.Helper()
	return bootOn(t, engine.Platform{}, front, user, setup...)
}

// bootOn is boot in a client of platform p.
func bootOn(t *testing.T, p engine.Platform, front, user string, setup ...string) (*engine.Engine, *host) {
	t.Helper()
	t.Chdir(t.TempDir())
	if err := os.WriteFile("user.tf", []byte(user), 0o600); err != nil {
		t.Fatal(err)
	}
	h := &host{}
	e := engine.New(h, libDirs(), engine.WithPlatform(p))
	if err := e.EnableHookEvents("GTF_BOOT_DONE"); err != nil {
		t.Fatal(err)
	}
	if front != "" {
		e.Type("/set gtf_front=" + front)
	}
	for _, s := range setup {
		e.Type(s)
	}
	e.Run("/load -q -lib cairn cairn-gtf.tf", admin)
	return e, h
}

// steps are the lines the stubs printed; a "%" line is a failure.
func steps(t *testing.T, h *host) []string {
	t.Helper()
	for _, l := range h.shown {
		if strings.HasPrefix(l, "%") {
			t.Errorf("printed: %s", l)
		}
	}
	return slices.DeleteFunc(slices.Clone(h.shown), func(l string) bool { return l == "" })
}

// BOOT-02 and BOOT-03, and a host with none of the commands.
func TestBootWithoutHost(t *testing.T) {
	for _, entry := range []string{"tui", "gui"} {
		t.Run(entry, func(t *testing.T) {
			e, h := boot(t, entry, "")
			e.RunDue()
			same(t, "shown", h.shown, nil)
			h.shown = nil
			e.Run("/test echo(gtf__defined('lconnect') & gtf__defined('~gtf_cs_start'))", typed)
			same(t, "loaded", h.shown, []string{"1"})
		})
	}
}

// BOOT-02, BOOT-05, BOOT-06, BOOT-07.
func TestBootOrder(t *testing.T) {
	user := `/def -hGTF_BOOT_DONE r=/echo ready
/test echo(strcat("user ", emojitype))
/set emojitype=off
`
	setup := append(slices.Clone(hostStubs), `/def wpmu_front_boot = /echo front`)
	e, h := boot(t, "tui", user, setup...)
	same(t, "steps", steps(t, h), []string{"wpstate load", "front", "wpmu_boot worlds", "wpmu_boot startup",
		"user on", "ext activate-enabled", "wpmu_boot restore", "wpmu_boot done", "ready",
		"lib check -c~cairnrt_boot_checked"})
	if e.Var("emojitype") != "off" {
		t.Errorf("emojitype: %q", e.Var("emojitype"))
	}
	h.shown = nil
	e.Run("/load -q -lib cairn cairn-gtf.tf", admin)
	same(t, "a second start", h.shown, nil)
}

// BOOT-30, BOOT-32: the typed /addworld opens the window, and the person's
// own macro stands.
func TestWindowsAtStart(t *testing.T) {
	setup := append(slices.Clone(hostStubs), `/def wpmu_dialog = /echo window %1%; /return 1`)
	for user, want := range map[string]string{"": "window worlds-add", "/def addworld = /echo mine\n": "mine"} {
		e, h := bootOn(t, engine.Platform{Capabilities: []string{"dialogs"}}, "gui", user, setup...)
		e.RunDue()
		h.shown = nil
		e.Type("/addworld")
		e.RunDue()
		if !slices.Contains(h.shown, want) {
			t.Errorf("%q: %q", user, h.shown)
		}
	}
}

// The front end is %gtf_front, else the platform: the terminal is the tui.
func TestFrontByPlatform(t *testing.T) {
	for kind, tui := range map[string]bool{"terminal": true, "desktop": false, "web": false, "mobile": false, "": false} {
		e, h := bootOn(t, engine.Platform{Kind: kind}, "", "")
		complaints(t, kind, h.shown)
		if _, ok := e.Definition("~cairn_panel_keys"); ok != tui {
			t.Errorf("%q: panel keys %v", kind, ok)
		}
		if _, ok := e.Definition("kbstyle_apply"); ok == tui {
			t.Errorf("%q: keyboard style %v", kind, ok)
		}
	}
}

// The names scripts used for the charset settings still work, ahead of the
// neutral ones.
func TestOldSettingNames(t *testing.T) {
	e, h := boot(t, "gui", "", `/def -i charset_menu = /return 1`)
	h.shown = nil
	got := func() []string {
		h.shown = nil
		e.Run(`/test echo(gtf__setting("cs_wait"))`, typed)
		return h.shown
	}
	same(t, "unset", got(), []string{""})
	e.Run("/set gtf_cs_wait=10", typed)
	same(t, "neutral", got(), []string{"10"})
	e.Run("/set wpmu_cs_wait=20", typed)
	same(t, "old", got(), []string{"20"})
	e.Run("/set wpmu_charset_menu=off", typed)
	e.FireHook(engine.HookEvent{Name: "CONNECT", World: "w", Args: []string{"w"}})
	for _, l := range []string{"1) UTF-8", "2) GB", "charset?"} {
		e.ProcessPrompt("w", l)
	}
	same(t, "sent", h.sent, nil)
}

// BOOT-01: each front end's own keys.
func TestFrontEnds(t *testing.T) {
	e, h := boot(t, "tui", "", hostStubs...)
	h.shown = nil
	if !e.PressKey("^O") {
		t.Error("tui: ^O not bound")
	}
	e.RunDue()
	same(t, "tui", h.shown, []string{"winnav next"})

	for _, c := range []struct {
		name, user, profile string
		bound               bool
	}{
		{"default", "", "tf", true},
		{"chosen in a startup file", "/set keyboard_style=pc\n", "pc", false},
		{"the person's binding", "/def -b'^A' = /echo mine\n/set keyboard_style=pc\n", "pc", true},
	} {
		t.Run(c.name, func(t *testing.T) {
			e, _ := boot(t, "gui", c.user, hostStubs...)
			if got := e.Var("keyboard_profile"); got != c.profile {
				t.Errorf("profile: %q", got)
			}
			k := e.PressKey("^A")
			if k != c.bound {
				t.Errorf("^A bound: %v", k)
			}
		})
	}
}

// BOOT-04. The library stays private when the host settles the offer later.
func TestMissingLibraries(t *testing.T) {
	setup := append(slices.Clone(hostStubs), "/set missing=x y", "/set settle=0")
	e, h := boot(t, "gui", "", setup...)
	same(t, "offered", steps(t, h), []string{"wpstate load", "lib offer -c~cairnrt_boot_rest x y"})
	h.shown = nil
	e.Run("/~cairnrt_boot_rest", typed)
	same(t, "settled", steps(t, h), []string{"wpmu_boot worlds", "wpmu_boot startup", "ext activate-enabled",
		"wpmu_boot restore", "wpmu_boot done", "lib check -c~cairnrt_boot_checked"})
	h.shown = nil
	e.Run(`/test echo(gtf__quoted("a"))`, untrusted)
	same(t, "helpers", h.shown, []string{"% gtf__quoted: no such function"})
}

// BOOT-10.
func TestUpdateCheck(t *testing.T) {
	_, h := boot(t, "gui", "", append(slices.Clone(hostStubs), "/set updates=a b off c")...)
	got := steps(t, h)
	same(t, "updates", got[slices.Index(got, "lib check -c~cairnrt_boot_checked"):],
		[]string{"lib check -c~cairnrt_boot_checked", "lib update a", "lib update -a b c"})

	setup := append(slices.Clone(hostStubs), "/def lib_check_due = /return 0")
	_, h = boot(t, "gui", "", setup...)
	if got := steps(t, h); slices.Contains(got, "lib check -c~cairnrt_boot_checked") {
		t.Errorf("checked twice a day: %q", got)
	}
}

// BOOT-20 and BOOT-21.
func TestRelayCommands(t *testing.T) {
	e, h, _ := start(t)
	e.Run("/load -q cairn-connect.tf", typed)
	for _, c := range []struct{ typed, want string }{
		{"/lconnect h 1", "-L h 1"},
		{"/rconnect home h 1", "-r home h 1"},
	} {
		h.shown = nil
		e.Type("/def -i connect = /echo - %*")
		h.shown = nil
		e.Type(c.typed)
		if !slices.Contains(h.shown, c.want) {
			t.Errorf("%s: %q", c.typed, h.shown)
		}
	}
}

// BOOT-30 to BOOT-32.
func TestWorldWindows(t *testing.T) {
	setup := []string{`/def wpmu_dialog = /echo window %1%; /return window`, "/set window=1", "/set gtf_front=gui"}
	e, h, _ := start(t)
	for _, s := range setup {
		e.Type(s)
	}
	e.SetPlatform(lang.Platform{Capabilities: []string{"dialogs"}})
	h.shown = nil
	e.Run("/load -q cairn-worlds.tf", typed)
	same(t, "loading", h.shown, nil)
	h.worlds = []engine.WorldDef{{Name: "old", Host: "h", Port: "1"}}
	said := func(script string) []string {
		h.shown = nil
		e.Type(script)
		e.RunDue()
		return h.shown
	}
	listed := func(lines []string) bool { return strings.Contains(strings.Join(lines, " "), "old") }

	same(t, "BOOT-30 typed", said("/addworld"), []string{"window worlds-add"})
	e.Run("/addworld a h 1", admin)
	if h.WorldType("a"); !h.HasWorld("a") {
		t.Error("BOOT-30: a script's /addworld defined nothing")
	}
	h.shown = nil
	e.Run("/addworld", admin)
	if slices.Contains(h.shown, "window worlds-add") {
		t.Errorf("BOOT-30 script: %q", h.shown)
	}
	same(t, "BOOT-31 -g", said("/listworlds -g"), []string{"window worlds"})
	same(t, "BOOT-31 bare", said("/listworlds"), []string{"window worlds"})
	if got := said("/listworlds -s"); !listed(got) {
		t.Errorf("BOOT-31 options: %q", got)
	}
	h.shown = nil
	e.Run("/test echo($(/listworlds -s))", admin)
	if !listed(h.shown) {
		t.Errorf("BOOT-31 captured: %q", h.shown)
	}
	if got := said("/test echo($(/listworlds))"); !listed(got) {
		t.Errorf("BOOT-31 bare captured: %q", got)
	}
	if got := said("/listworlds %| /nope_%{*}"); slices.Contains(got, "window worlds") {
		t.Errorf("BOOT-31 piped: %q", got)
	}
	e.Run("/set window=0", typed)
	if got := said("/listworlds"); !listed(got) {
		t.Errorf("BOOT-31 no window: %q", got)
	}
	e.Run("/def listworlds = /echo mine", typed)
	e.Run("/load -q cairn-worlds.tf", typed)
	same(t, "BOOT-32", said("/listworlds"), []string{"mine"})
}

// BOOT-30: without windows the commands are not replaced.
func TestNoWorldWindows(t *testing.T) {
	e, h, _ := start(t, "cairn-worlds.tf")
	e.Run("/test echo(gtf__defined('addworld') | gtf__defined('listworlds'))", typed)
	same(t, "replaced", h.shown, []string{"0"})
}

// CKY-10, CKY-15: auto says what it came to; the style's commands can be
// redefined in the person's files.
func TestKeyboardStyleCommands(t *testing.T) {
	_, h := boot(t, "gui", "/def -i kbstyle_apply = /echo - mine %*\n", hostStubs...)
	if !slices.Contains(h.shown, "mine") {
		t.Errorf("redefined kbstyle_apply: %q", h.shown)
	}
	e, h := boot(t, "gui", "", "/set HOME=/Users/x")
	for _, c := range []struct{ typed, want string }{
		{"/keyboard auto", "% Keyboard style: auto (mac)."},
		{"/keyboard", "% Keyboard style: auto (mac). Change it with /keyboard auto|pc|mac|tf."},
		{"/keyboard pc", "% Keyboard style: pc."},
	} {
		h.shown = nil
		e.Type(c.typed)
		e.RunDue()
		same(t, c.typed, h.shown, []string{c.want})
	}
	e.Type("/keyboard tf")
	e.Run("/kbstyle_unbind ^A", typed)
	if e.PressKey("^A") {
		t.Error("/kbstyle_unbind ^A: still bound")
	}
	e.Run("/kbstyle_apply", typed)
	if !e.PressKey("^A") {
		t.Error("/kbstyle_apply: ^A not back")
	}
}

// BOOT-20 to BOOT-24.
func TestConnectCommands(t *testing.T) {
	e, h, _ := start(t)
	e.Run("/load -q cairn-connect.tf", typed)
	same(t, "loading", h.shown, nil)
	e.Run("/def -i -ag -h'CONFLICT' q", typed)
	e.Run("/addworld Typhon_Accords h 1%; /addworld Bob_s h 2", typed)
	// A client's /connect is reached as the built-in; a user command of the
	// same name stands in for it here.
	e.Run("/def -i connect_seen = /echo %*", typed)
	for _, c := range []struct{ rule, typed, want string }{
		{"BOOT-22", "Typhon Accords", "Typhon_Accords"},
		{"BOOT-22 quote", "bob's", "Bob_s"},
		{"BOOT-22 option", "-q typhon accords", "-q Typhon_Accords"},
		{"BOOT-22 host", "h 4000", "h 4000"},
		{"BOOT-22 unknown", "no such place", "no such place"},
		{"BOOT-23", "-r home Typhon Accords", "-r home Typhon_Accords"},
	} {
		h.shown = nil
		e.Run("/let _args=%; /~cairn_spaced "+c.typed+"%; /test echo(_args)", typed)
		same(t, c.rule, h.shown, []string{c.want})
	}
}

// /ver and /version are the engine's, made from the client's own identity.
func TestVersionIsNotOurs(t *testing.T) {
	e, h, _ := start(t)
	for _, f := range []string{"cairn-connect.tf", "cairn-worlds.tf"} {
		e.Run("/load -q "+f, typed)
	}
	h.shown = nil
	e.Run("/list -s -msimple ver%; /list -s -msimple version", typed)
	same(t, "definitions", h.shown, nil)
}

// The world names typed with spaces, with these /connect and /world in place.
func TestSpacedWorldNames(t *testing.T) {
	for _, entry := range []string{"tui", "gui"} {
		for _, saved := range []string{"Typhon_Accords", "Typhon Accords", "Typhon's_Accords"} {
			t.Chdir(t.TempDir())
			typedName := "typhon accords"
			if saved == "Typhon's_Accords" {
				typedName = "Typhon s Accords"
			}
			d := &dialer{}
			d.host.worlds = []engine.WorldDef{{Name: saved, Host: "h", Port: "1"}}
			e := engine.New(d, libDirs())
			e.Run("/set gtf_front="+entry, engine.Source{})
			e.Run("/load -q cairn-gtf.tf", engine.Source{})
			e.RunDue()
			check := func(line string, want ...string) {
				t.Helper()
				d.asked, d.shown = nil, nil
				e.Type(line)
				e.RunDue()
				if !slices.Equal(d.asked, want) {
					t.Errorf("%s, %q, %s: got %q, want %q (%q)", entry, saved, line, d.asked, want, d.shown)
				}
			}
			connected := "connect " + saved + " h 1 tls=false"
			check("/connect "+typedName, connected)
			check("/connect -x "+typedName, "connect "+saved+" h 1 tls=true")
			check("/world "+typedName, connected)
			check("/world -x "+typedName, "connect "+saved+" h 1 tls=true")
			check("/world", connected)
			check("/connect other.host 4000", "connect  other.host 4000 tls=false")
			check("/world other.host 4000", "connect  other.host 4000 tls=false")
			check("/connect no such world")
			check("/connect nowhere else", "connect  nowhere else tls=false")

			d.open = []string{"first", saved}
			check("/fg "+typedName, "fg "+saved)
			d.at = 0
			check("/world "+typedName, "fg "+saved)
			check("/dc "+typedName, "dc "+saved)
			d.shown = nil
			e.Type("/require -q complete.tf")
			e.Type("/test echo(gtf__world_words(names('world')))")
			e.RunDue()
			want := []string{saved}
			if saved == "Typhon Accords" {
				want = []string{"Typhon_Accords"}
			}
			same(t, "offered", d.shown, want)
		}
	}
}

// BOOT-08: a client that keeps the order itself gets the files and no steps.
func TestClientKeepsTheOrder(t *testing.T) {
	setup := append(slices.Clone(hostStubs), "/set cairn_boot_stage=app")
	for front, part := range map[string]string{"tui": "~cairn_panel_keys", "gui": "kbstyle_apply"} {
		e, h := boot(t, front, "", setup...)
		e.RunDue()
		if got := steps(t, h); len(got) != 0 {
			t.Errorf("%s steps: %q", front, got)
		}
		for _, name := range []string{"lconnect", part} {
			if _, ok := e.Definition(name); !ok {
				t.Errorf("%s: no %s", front, name)
			}
		}
	}
}

// BOOT-40: scripts written for the earlier names, reading what is current.
func TestEarlierNames(t *testing.T) {
	user := `/def -hWPMU_BOOT_DONE r=/echo ready
/def -i seen = /echo %wpmu_platform %wpmu_os %wpmu_front %wpmu_keyboard $[wpmu_typed()]
`
	setup := append(slices.Clone(hostStubs), `/def wpmu_front_boot = /echo front`)
	e, h := bootOn(t, engine.Platform{Kind: "desktop", OS: "linux"}, "gui", user, setup...)
	if !slices.Contains(h.shown, "ready") {
		t.Errorf("no hook: %q", h.shown)
	}
	h.shown = nil
	e.Type("/seen")
	e.SetPlatform(engine.Platform{Kind: "web", OS: "js", NoKeyboard: true})
	e.Run("/seen", engine.Source{})
	e.Run("/set wpmu_os=mine", typed)
	same(t, "seen", h.shown, []string{"desktop linux gui 1 1", "web js gui 0 0", "% gtf_os is read-only"})
}

// A client or a person that still sets the earlier name of the front end.
func TestEarlierFrontName(t *testing.T) {
	e, h := boot(t, "", "", "/set wpmu_front=tui")
	complaints(t, "old front", h.shown)
	if _, ok := e.Definition("~cairn_panel_keys"); !ok || e.Var("gtf_front") != "tui" {
		t.Errorf("front: %q", e.Var("gtf_front"))
	}
}
