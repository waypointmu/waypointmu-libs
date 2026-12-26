// SPDX-License-Identifier: GPL-3.0-or-later

// Runs waypoint-favlayouts through the real desktop engine. It belongs to package engine of
// waypointmu (app/engine) and is compiled into it with `go test -overlay` (run.sh); nothing is written
// into that repository.

package engine

import (
	"encoding/json"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/waypointmu/waypointmu/ui/wm"
)

const favPkg = "c/waypointmu/waypoint-favlayouts"

// A game's widget and two packages', in snap regions, sized, two of them tabbed, one folded.
const arrangedBridge = `{"v":1,"mode":"snap","locked":false,"input":"text","floats":{},"closed":[],"collapsed":["win:chat"],
 "root":{"kind":"split","dir":"row","sizes":[0.17,0.52,0.31],"kids":[
  {"kind":"region","id":"left","name":"Left","tabs":["win:chat"],"active":"win:chat"},
  {"kind":"text"},
  {"kind":"region","id":"right-top","name":"Right top","tabs":["gp:ship/status","win:vitals"],"active":"win:vitals"}]}}`

const arrangedOther = `{"v":1,"mode":"free","locked":true,"input":"full","floats":{"win:vitals":{"x":0.1,"y":0.1,"w":0.3,"h":0.3}},"closed":[],"collapsed":[],
 "root":{"kind":"text"}}`

const arrangedOld = `{"v":1,"mode":"free","locked":false,"input":"text","floats":{},"closed":["win:map"],"collapsed":[],"root":{"kind":"text"}}`

type favRig struct {
	t          *testing.T
	s          screenTest
	port       int
	home, data string
	rec        *fakeRecords
}

func newFavRig(t *testing.T) *favRig {
	_, port := startLoginGame(t)
	return &favRig{t: t, port: port, home: t.TempDir(), data: t.TempDir(),
		rec: &fakeRecords{ext: map[string]map[string]any{"mush": {}, "ship": {}, "third": {}}}}
}

func (g *favRig) start() {
	g.s = newScreenEngineWith(g.t, true, func(o *Options) { o.Home, o.DataDir = g.home, g.data })
	g.s.e.SetWorldRecords(g.rec)
}

func (g *favRig) restart() {
	g.s.e.Close()
	time.Sleep(300 * time.Millisecond)
	g.start()
}

func (g *favRig) answer() {
	for _, q := range g.s.e.PendingPermissions() {
		_ = g.s.e.AnswerPermission(q.ID, "once")
	}
}

func (g *favRig) wait(what string, cond func() bool) {
	g.t.Helper()
	eventually(g.t, g.s.r, what, func() bool { g.answer(); return cond() })
}

func (g *favRig) connect(world string) {
	g.t.Helper()
	if _, err := g.s.e.Connect(WorldSpec{Name: world, Host: "127.0.0.1", Port: g.port}); err != nil {
		g.t.Fatal(err)
	}
	g.wait(world+" greets", func() bool { return g.s.r.has(world + "|game|Welcome to the test game") })
}

func (g *favRig) same(world, want string) bool {
	got, err := g.s.e.WidgetLayout(world)
	var a, b any
	return err == nil && json.Unmarshal([]byte(got), &a) == nil && json.Unmarshal([]byte(want), &b) == nil && reflect.DeepEqual(a, b)
}

func (g *favRig) arrange(world, layout string) {
	g.t.Helper()
	if err := g.s.e.SetWidgetLayout(world, layout); err != nil {
		g.t.Fatal(err)
	}
	if !g.same(world, layout) {
		g.t.Fatalf("%s: the arrangement was not kept", world)
	}
}

func (g *favRig) msg(world string, v map[string]any) {
	g.t.Helper()
	b, _ := json.Marshal(v)
	if err := g.s.e.ScreenMessage(world, favPkg, "layouts", string(b)); err != nil {
		g.t.Fatal(err)
	}
}

func (g *favRig) labels() string {
	var out []string
	for _, sc := range g.s.e.MenuSections() {
		for _, it := range sc.Items {
			l := it.Label
			if it.Checked {
				l = "*" + l
			}
			out = append(out, l)
		}
	}
	return strings.Join(out, ",")
}

func (g *favRig) click(label string) {
	g.t.Helper()
	for _, sc := range g.s.e.MenuSections() {
		for _, it := range sc.Items {
			if it.Label == label {
				if err := g.s.e.RunMenuSection(favPkg, "recent", it.ID); err != nil {
					g.t.Fatal(err)
				}
				return
			}
		}
	}
	g.t.Fatalf("no menu entry %q in %s", label, g.labels())
}

func (g *favRig) footer() string {
	var out []string
	for _, sc := range g.s.e.MenuSections() {
		for _, it := range sc.Footer {
			out = append(out, it.ID)
		}
	}
	return strings.Join(out, ",")
}

func (g *favRig) ready() bool { return len(g.s.e.MenuSections()) == 1 && len(g.s.e.WorldFields()) == 2 }

// instances are the places the extension runs: "" is the client itself.
func (g *favRig) instances(worlds ...string) []string {
	var out []string
	_ = g.s.e.Do(func() {
		for _, w := range append([]string{""}, worlds...) {
			for _, id := range g.s.e.pkgManager().Running(w) {
				if id == favPkg {
					out = append(out, "in:"+w)
				}
			}
		}
	})
	return out
}

func TestFavLayoutsThroughTheEngine(t *testing.T) {
	g := newFavRig(t)
	g.start()
	g.connect("mush")

	// without the extension: no section, no world field; widgets are arranged and remembered
	if len(g.s.e.MenuSections()) != 0 || len(g.s.e.WorldFields()) != 0 {
		t.Fatal("layouts without the extension")
	}
	g.arrange("mush", arrangedOther)
	g.restart()
	if !g.same("mush", arrangedOther) {
		t.Fatal("without the extension the arrangement did not survive a restart")
	}

	// a layout an earlier build kept in the client's own file
	p := &wm.Profile{Widgets: json.RawMessage(arrangedOld)}
	if err := wm.SaveProfile(g.s.e.layoutsPath("mush"), "mush", "Ancient", "gui", p, nil, time.Now()); err != nil {
		t.Fatal(err)
	}
	g.connect("mush")
	g.s.link("mush", os.Getenv("FAVLAYOUTS_DIR"))
	g.s.e.PlayerSend("mush", "/package -g -e "+favPkg)
	g.wait("the extension is on", g.ready)

	g.s.e.Foreground("mush")
	g.s.e.PlayerSend("mush", "/favlayouts load Nothing-by-this-name")
	g.wait("the earlier layout is in the menu", func() bool { return g.labels() == "Ancient" })
	g.click("Ancient")
	g.wait("the earlier layout comes back as it was", func() bool { return g.same("mush", arrangedOld) })
	g.wait("the window is told to read it", func() bool { return len(g.s.r.named("widget-layout")) > 0 })

	g.arrange("mush", arrangedBridge)
	g.msg("mush", map[string]any{"op": "save", "name": "Bridge"})
	g.wait("Bridge saved, checked", func() bool { return strings.Contains(g.labels(), "*Bridge") })
	g.arrange("mush", arrangedOther)
	g.click("Bridge")
	g.wait("Bridge comes back", func() bool { return g.same("mush", arrangedBridge) })

	g.msg("mush", map[string]any{"op": "rename", "name": "Bridge", "to": "Ops"})
	g.wait("renamed", func() bool { return strings.Contains(g.labels(), "Ops") && !strings.Contains(g.labels(), "Bridge") })
	g.msg("mush", map[string]any{"op": "save", "name": "Gone"})
	g.wait("a second one", func() bool { return strings.Contains(g.labels(), "Gone") })
	g.msg("mush", map[string]any{"op": "remove", "name": "Gone"})
	g.wait("deleted", func() bool { return !strings.Contains(g.labels(), "Gone") })
	g.msg("mush", map[string]any{"op": "save", "name": "Minimal"})
	g.wait("a preset's name is refused", func() bool {
		for _, d := range g.s.posted() {
			if d["error"] == "That name belongs to a preset." {
				return true
			}
		}
		return false
	})
	g.msg("mush", map[string]any{"op": "export", "name": "Ops"})
	var doc string
	g.wait("exported", func() bool {
		for _, d := range g.s.posted() {
			if s, _ := d["doc"].(string); strings.Contains(s, `"Ops"`) {
				doc = s
			}
		}
		return doc != ""
	})
	g.msg("mush", map[string]any{"op": "import", "doc": strings.Replace(doc, `"Ops"`, `"Copy"`, 1)})
	g.wait("imported", func() bool { return strings.Contains(g.labels(), "Copy") })

	g.msg("mush", map[string]any{"op": "load", "name": "Default (preset)"})
	g.wait("Default applied", func() bool { got, _ := g.s.e.WidgetLayout("mush"); return got == "" })
	g.s.e.PlayerSend("mush", "/favlayouts load Ops")
	g.wait("loaded by the command, everything where it was", func() bool { return g.same("mush", arrangedBridge) })
	time.Sleep(500 * time.Millisecond) // storage writes are asynchronous

	// after a restart, with no world open at all, the menu is the client's
	g.restart()
	g.wait("the menu section and the fields with zero worlds open", g.ready)
	if open, _ := g.s.e.Sessions(); len(open) != 0 {
		n := len(open)
		t.Fatalf("%d worlds open", n)
	}

	// three worlds connected: still one instance, the client's
	for _, w := range []string{"mush", "ship", "third"} {
		g.connect(w)
	}
	if got := g.instances("mush", "ship", "third"); len(got) != 1 || got[0] != "in:" {
		t.Fatalf("instances %v", got)
	}

	// Use Layout, with the world asked to connect before the extension has started
	g.arrange("mush", arrangedOther)
	_ = g.rec.SetWorldExt("mush", favPkg+".layout", "Ops")
	_ = g.rec.SetWorldExt("mush", favPkg+".anyway", true)
	g.restart()
	g.connect("mush")
	g.wait("Use Layout is applied to a world that connected at start", func() bool { return g.same("mush", arrangedBridge) })

	// without "anyway" and without GMCP+ screens it is applied too, after the short wait
	_ = g.rec.SetWorldExt("mush", favPkg+".anyway", false)
	g.arrange("mush", arrangedOther)
	_ = g.s.e.Do(func() { g.s.e.worldEvent("world.connected", "mush") })
	g.wait("applied after the GMCP+ wait", func() bool { return g.same("mush", arrangedBridge) })

	// the world's windows moved away from the layout in use (a panel dragged, the input bar floated): the Layouts
	// section offers Update, running it makes the layout what is on screen, and the offer goes away
	g.s.e.Foreground("mush")
	moved := strings.Replace(arrangedBridge, `"input":"text"`, `"input":"float","inputBox":{"x":0.2,"y":0.8,"w":0.5,"h":0.08}`, 1)
	g.arrange("mush", moved)
	_ = g.s.e.Do(func() { g.s.e.sc.bus.Raise("", "arrangement.changed", map[string]any{"world": "mush"}) })
	g.wait("Update is offered once the windows moved", func() bool { return strings.HasPrefix(g.footer(), "update,") })
	if err := g.s.e.RunMenuSection(favPkg, "recent", "update"); err != nil {
		t.Fatal(err)
	}
	g.wait("the offer goes once the layout is what is on screen", func() bool { return !strings.Contains(g.footer(), "update") })
	g.arrange("mush", arrangedOther)
	g.msg("mush", map[string]any{"op": "load", "name": "Default (preset)"})
	g.s.e.PlayerSend("mush", "/favlayouts load Ops")
	g.wait("the updated layout brings the floating input bar back", func() bool { return g.same("mush", moved) })

	if err := g.s.e.RunMenuSection(favPkg, "recent", "manage"); err != nil {
		t.Fatal(err)
	}
	g.wait("the window is shown", func() bool { return len(g.s.r.named("screen-show")) > 0 })
}
