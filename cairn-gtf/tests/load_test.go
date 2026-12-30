// Loading the whole of cairn-gtf: quiet, its helpers private, and no command
// runs what a trigger hands it.
package gtftest

import (
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/waypointmu/gtfparser2/engine"
)

// ours lists the files of this library.
func ours(t *testing.T) []string {
	t.Helper()
	files, err := filepath.Glob(filepath.Join(libDir, "*.tf"))
	if err != nil || len(files) == 0 {
		t.Fatal("no library files", err)
	}
	return files
}

func TestLoadingIsSilent(t *testing.T) {
	for _, front := range []string{"tui", "gui"} {
		for _, load := range []string{"/load -q ", "/load -q -lib cairn "} {
			t.Chdir(t.TempDir())
			h := &host{}
			e := engine.New(h, libDirs())
			e.Run("/set gtf_front="+front, admin)
			e.Run(load+"cairn-gtf.tf", admin)
			e.RunDue()
			complaints(t, front+" "+load, h.shown)
		}
	}
}

func TestEachFileIsSilent(t *testing.T) {
	for _, load := range []string{"/load -q ", "/require -q "} {
		for _, file := range ours(t) {
			t.Chdir(t.TempDir())
			h := &host{}
			e := engine.New(h, libDirs())
			e.Run(load+file, typed)
			e.RunDue()
			complaints(t, load+filepath.Base(file), h.shown)
		}
	}
}

// MAC-24: the key files say nothing in any order, under any keyboard style.
func TestKeyFilesInAnyOrder(t *testing.T) {
	files := []string{"kbregion.tf", "cairn-kbbind.tf", "cairn-kbstyle.tf"}
	for i := range 6 {
		rest := slices.Clone(files)
		var order []string
		for n := i; len(rest) > 0; n /= len(rest) + 1 {
			k := n % len(rest)
			order, rest = append(order, rest[k]), slices.Delete(rest, k, k+1)
		}
		t.Run(strings.Join(order, " "), func(t *testing.T) {
			e, h, _ := start(t, order...)
			for _, style := range []string{"pc", "web", "tf", "pc"} {
				e.Run("/kbstyle_apply "+style, engine.Source{})
			}
			for _, f := range order {
				e.Run("/load -q "+f, engine.Source{})
			}
			complaints(t, strings.Join(order, " "), h.shown)
		})
	}
}

// LIB-06: what a trigger hands a command of this library is data.
func TestArgumentsAreData(t *testing.T) {
	payloads := []string{
		`x%;/set pwned=1`, `$(/set pwned=1)`, `$[pwned:=1]`, `");pwned:=1;strcat("`, `1) | (pwned:=1`,
		`a\%;/set pwned=1`, `-w$[pwned:=1] a`, `-r $[pwned:=1] a b`, `a $[pwned:=1] $(/set pwned=1)`,
	}
	const trigger = `/def -i -p999 -mregexp -t"^PAY (.*)$$" zzpay = `
	for _, name := range strings.Fields("lconnect rconnect connect world addworld listworlds keyboard kbstyle_apply kbstyle_unbind") {
		t.Chdir(t.TempDir())
		h := &host{}
		e := engine.New(h, libDirs())
		e.Run("/set gtf_front=gui", typed)
		e.Run("/load -q cairn-gtf.tf", typed)
		e.SetWorld("w")
		e.Run(trigger+"/"+name+" %%{P1}", typed)
		for _, p := range payloads {
			e.ProcessLine(engine.Line{World: "w", Text: "PAY " + p})
			e.RunDue()
			if got := said(e, h, `/test echo(var_exists("pwned"))`, typed); !slices.Contains(got, "0") {
				t.Errorf("/%s ran %s: %q", name, p, got)
				e.Run("/unset pwned", typed)
			}
		}
	}
}

// Loaded with -lib, the helpers are hidden from the lanes below, also when the
// client settles the offer of libraries later.
func TestPrivateHelpers(t *testing.T) {
	e, h := boot(t, "gui", "")
	h.shown = nil
	e.Run(`/test echo(gtf__setting("cs_wait"))`, untrusted)
	same(t, "helpers", h.shown, []string{"% gtf__setting: no such function"})
}
