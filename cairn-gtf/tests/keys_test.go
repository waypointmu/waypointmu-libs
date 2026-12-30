// The panel keys and the keyboard style (spec/52-cairn-keys.md).
package gtftest

import (
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/waypointmu/gtfparser2/engine"
)

// CKY-01 to CKY-07: the panel keys, beside every default binding.
func TestPanelKeys(t *testing.T) {
	e, _ := typing(t)
	bindings := func() map[string]string {
		m := map[string]string{}
		for _, b := range e.KeyBindings() {
			m[b.Key] = b.Body
		}
		return m
	}
	before := bindings()
	e.Run("/require -q cairn-kbbind.tf", engine.Source{})
	after := bindings()
	for key, body := range before {
		if after[key] != body {
			t.Errorf("CKY-07: %q now runs %q", key, after[key])
		}
	}
	want := map[string]string{"^Xe": "/emoji pick"}
	for keys, action := range map[string]string{"^Xn ^O ^Xo": "next", "^Xp ^XO": "prev", "^Xx ^X^X": "world",
		"^X0": "close", "^X/ ^X?": "numbers", "^Xf": "focus toggle", "^Xz": "zoom", "^Xw": "mode", "^Xm": "menu",
		"^Xt": "tab next", "^XT": "tab prev", "^Xa": "attention", "^X-": "resize -4", "^X+ ^X=": "resize +4",
		"^X^[[A ^X^[OA": "up", "^X^[[B ^X^[OB": "down", "^X^[[C ^X^[OC": "right", "^X^[[D ^X^[OD": "left",
		"^X1": "goto 1", "^X3": "goto 3", "^X9": "goto 9"} {
		for _, key := range strings.Fields(keys) {
			want[key] = "/winnav " + action
		}
	}
	for key, body := range want {
		if after[key] != body {
			t.Errorf("CKY: %q runs %q, want %q", key, after[key], body)
		}
	}
}

// CKY-11 to CKY-13.
func TestKeyboardStyles(t *testing.T) {
	e, _ := typing(t, "kb-tf.tf", "cairn-kbstyle.tf")
	bound := func(key string) bool {
		return slices.ContainsFunc(e.KeyBindings(), func(b engine.KeyBinding) bool { return b.Key == key })
	}
	gone := map[string]string{"pc": "^A ^F", "tf": "", "web": "^A ^B ^D ^E ^F ^K ^N ^P ^T ^U ^W"}
	check := func(style string) {
		t.Helper()
		same(t, "CKY style", []string{e.Var("keyboard_profile")}, []string{style})
		for _, key := range strings.Fields("^A ^B ^D ^E ^F ^K ^N ^P ^T ^U ^W") {
			if bound(key) == slices.Contains(strings.Fields(gone[style]), key) {
				t.Errorf("CKY-12/13 %s: %s bound %v", style, key, bound(key))
			}
		}
	}
	// Without %gtf_os, "auto" goes by OS and HOME.
	for style, set := range map[string]string{"pc": "/set OS=Windows_NT", "mac": "/set HOME=/Users/x", "tf": "/set HOME=/nowhere"} {
		e.Run("/set OS=", engine.Source{})
		e.Run(set, engine.Source{})
		e.Run("/keyboard auto", engine.Source{})
		check(style)
	}
	for _, style := range []string{"pc", "tf", "mac"} {
		e.Run("/keyboard "+style, engine.Source{})
		check(style)
	}
	e.Run("/kbstyle_apply web", engine.Source{})
	check("web")
}

// CKY-10 to CKY-14: a style takes bindings away and puts them back.
func TestKeyboardStyle(t *testing.T) {
	e, k := typing(t, "cairn-kbstyle.tf")
	e.Run("/keyboard pc", engine.Source{})
	k.set("abc|")
	if e.PressKey("^A") {
		t.Errorf("pc: ^A still bound")
	}
	e.Run("/keyboard tf", engine.Source{})
	press(t, e, k, "CKY back", "abc|", "|abc", "^A")
}

// The panel keys keep ^Xx and ^X^X whichever file loads first.
func TestSharedKeys(t *testing.T) {
	for _, order := range [][]string{{"kbregion.tf", "cairn-kbbind.tf"}, {"cairn-kbbind.tf", "kbregion.tf"}} {
		t.Run(order[0], func(t *testing.T) {
			e, h, _ := start(t, order...)
			e.Run("/def -i winnav = /echo panel %%*", engine.Source{})
			h.shown = nil
			e.PressKey("^Xx")
			e.PressKey("^X^X")
			same(t, strings.Join(order, " then "), h.shown, []string{"panel world", "panel world"})
		})
	}
}

func TestKeysBoundFirst(t *testing.T) {
	t.Chdir(t.TempDir())
	k := &keyboard{}
	e := engine.New(k, libDirs())
	// The same keys, in other notations too; a sequence the library's begin
	// with (^[[1;5, ^X^) and one that begins with the library's (^Y is free,
	// ^Uq extends ^U).
	mine := []string{"^A", "\x1b[A", "^[;", "^[w", "^x@", "^Uq", "^[[1;5", "^Xo", "^X^", "^Y"}
	run := func(command string) { e.Run(command, engine.Source{}) }
	for i, seq := range mine {
		run("/def -i -b'" + seq + "' = /echo mine" + string(rune('0'+i)))
	}
	k.shown = nil
	for _, file := range []string{filepath.Join(coreDir, "stdlib.tf"), "kbregion.tf", "cairn-kbbind.tf", "cairn-kbstyle.tf"} {
		run("/load -q " + file)
	}
	run("/keyboard pc")
	run("/keyboard tf")
	for _, l := range k.shown {
		if !strings.HasPrefix(l, "% Keyboard style:") {
			t.Errorf("shown: %s", l)
		}
	}
	press := func(seq, want string) {
		t.Helper()
		k.shown = nil
		if !e.PressKey(seq) {
			t.Errorf("%q is not bound", seq)
			return
		}
		e.RunDue()
		if got := strings.Join(k.shown, "|"); got != want {
			t.Errorf("%q: got %q, want %q", seq, got, want)
		}
	}
	press("^A", "mine0")
	press("\x1b[A", "mine1")
	// The same keys written another way are still theirs.
	press("^[[A", "mine1")
	press("^X@", "mine4")
	press("^[;", "mine2")
	press("^[w", "mine3")
	press("^x@", "mine4")
	press("^Uq", "mine5")
	press("^[[1;5", "mine6")
	press("^Y", "mine9")
	// The panel keys win over the same keys; a mere beginning of theirs stays.
	k.shown = nil
	e.PressKey("^Xo")
	if got := strings.Join(k.shown, "|"); strings.Contains(got, "mine7") {
		t.Errorf("^Xo: the panel key lost: %q", got)
	}
	press("^X^", "mine8")
	// What does not clash is bound as usual.
	k.set("ab|")
	if !e.PressKey("^E") || !e.PressKey("^D") || k.line() != "ab|" {
		t.Errorf("^E ^D: %q", k.line())
	}
}

func TestNoKeyboard(t *testing.T) {
	for _, c := range []struct {
		front string
		files []string
	}{
		{"tui", []string{"kbregion.tf"}},
		{"gui", []string{"kbregion.tf"}},
	} {
		t.Run(c.front, func(t *testing.T) {
			t.Chdir(t.TempDir())
			// What a host that says nothing gets.
			usual, _ := on(t, engine.Platform{}, c.front, c.files...)
			want := bindings(usual)
			if len(want) < 60 {
				t.Fatalf("bindings: %d", len(want))
			}

			e, h := on(t, withoutKeys, c.front, c.files...)
			same(t, "bound without a keyboard", bindings(e), nil)
			// What scripts call by name is there.
			e.Run("/key_up", typed)
			e.Run("/key_meta_left", typed)
			e.Run("/dokey_home", typed)
			if c.files != nil {
				e.Run("/kb_set_mark", typed)
			}
			complaints(t, "without", h.shown)

			h.shown = nil
			e.SetPlatform(withKeys)
			e.RunDue()
			same(t, "said on attach", h.shown, nil)
			same(t, "attached", bindings(e), want)

			defined := len(e.Definitions())
			for _, p := range []engine.Platform{withoutKeys, withKeys, withKeys, withoutKeys, withKeys} {
				e.SetPlatform(p)
			}
			e.Run("/gtf_bind_keys", typed)
			e.RunDue()
			same(t, "said on reattach", h.shown, nil)
			same(t, "reattached", bindings(e), want)
			if got := len(e.Definitions()); got != defined {
				t.Errorf("definitions: %d, then %d", defined, got)
			}
		})
	}
}

// The person's bindings and hooks stand, and a style chosen meanwhile holds.
func TestKeyboardAttachedLater(t *testing.T) {
	t.Chdir(t.TempDir())
	e, h := on(t, withoutKeys, "gui")
	e.Type("/def -b'^E' = /echo mine")
	e.Type("/def -h'KEYBOARD *' -pmaxpri watch = /echo - keyboard %*")
	e.Type("/keyboard pc")
	h.shown = nil
	e.SetPlatform(withKeys)
	e.RunDue()
	same(t, "hooks", h.shown, []string{"keyboard attached"})
	h.shown = nil
	if !e.PressKey("^E") || e.PressKey("^A") || !e.PressKey("^D") {
		t.Error("keys after attach")
	}
	e.RunDue()
	same(t, "the person's key", h.shown[:1], []string{"mine"})
	h.shown = nil
	e.SetPlatform(withoutKeys)
	same(t, "detach", h.shown, []string{"keyboard detached"})
}

// The person's file may turn the default keys off on a terminal.
func TestDefaultKeysOff(t *testing.T) {
	t.Chdir(t.TempDir())
	e, h := on(t, engine.Platform{}, "tui")
	want := bindings(e)
	e.Type("/def -b'^Xq' = /echo q")
	h.shown = nil
	e.Run("/defaultkeys off", typed)
	complaints(t, "off", h.shown)
	same(t, "off", bound(e, "^A", "^I", "^Xn", "^Xq", "^[[A"), []string{"^Xq"})
	if n := len(bindings(e)); n != 1 {
		t.Errorf("off: %d bindings", n)
	}
	e.Run("/defaultkeys on", typed)
	complaints(t, "on", h.shown)
	if n := len(bindings(e)); n != len(want)+1 {
		t.Errorf("on again: %d bindings, want %d", n, len(want)+1)
	}
}
