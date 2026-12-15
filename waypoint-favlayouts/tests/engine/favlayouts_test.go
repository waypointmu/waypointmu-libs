// SPDX-License-Identifier: GPL-3.0-or-later

// Runs waypoint-favlayouts through the real desktop engine. It belongs to package engine of
// waypointmu-client and is compiled into it with `go test -overlay` (run.sh); nothing is written
// into that repository.

package engine

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/waypointmu/waypointmu/ui/wm"
)

const favPkg = "waypointmu/waypoint-favlayouts"

func TestFavLayoutsThroughTheEngine(t *testing.T) {
	_, port := startLoginGame(t)
	s := newScreenEngine(t, true)
	rec := &fakeRecords{ext: map[string]map[string]any{"mush": {}, "other": {favPkg + ".layout": "Night", favPkg + ".anyway": true}}}
	s.e.SetWorldRecords(rec)
	connect := func(name string) {
		t.Helper()
		if _, err := s.e.Connect(WorldSpec{Name: name, Host: "127.0.0.1", Port: port}); err != nil {
			t.Fatal(err)
		}
	}
	connect("mush")
	eventually(t, s.r, "greeting", func() bool { return s.r.has("mush|game|Welcome to the test game") })
	answerAll := func() {
		for _, q := range s.e.PendingPermissions() {
			_ = s.e.AnswerPermission(q.ID, "once")
		}
	}
	s.link("mush", os.Getenv("FAVLAYOUTS_DIR"))
	s.e.PlayerSend("mush", "/package -g -e "+favPkg)
	eventually(t, s.r, "the fields and the section", func() bool {
		answerAll()
		return len(s.e.WorldFields()) == 2 && len(s.e.MenuSections()) == 1
	})

	wait := func(what string, cond func() bool) {
		t.Helper()
		eventually(t, s.r, what, func() bool { answerAll(); return cond() })
	}
	sec := s.e.MenuSections()[0]
	if sec.Title != "Recent" || len(sec.Footer) != 3 || sec.Footer[0].Label != "Save Layout..." || sec.Footer[1].Label != "Load Layout..." || sec.Footer[2].Label != "Manage Layouts..." {
		t.Fatalf("section %+v", sec)
	}
	msg := func(world string, v map[string]any) {
		t.Helper()
		b, _ := json.Marshal(v)
		if err := s.e.ScreenMessage(world, favPkg, "layouts", string(b)); err != nil {
			t.Fatal(err)
		}
	}
	place := func(world, edge string, d float64) {
		t.Helper()
		if err := s.e.Do(func() {
			m := s.e.wmFor(world) // as when the world has a panel
			p := &wm.Profile{}
			p.DockTo("pkg:x/map", edge, wm.Depth{Frac: d})
			m.SetProfile(guiHead, p)
		}); err != nil {
			t.Fatal(err)
		}
	}
	profile := func(world string) string {
		var out string
		_ = s.e.Do(func() {
			if m := s.e.sc.wms[world]; m != nil {
				b, _ := json.Marshal(m.Profile(guiHead))
				out = string(b)
			}
		})
		return out
	}
	labels := func() string {
		var out []string
		for _, sc := range s.e.MenuSections() {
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
	names := func(world string) string { return strings.Join(wm.LayoutNames(s.e.layoutsPath(world)), ",") }
	click := func(label string) {
		t.Helper()
		for _, it := range s.e.MenuSections()[0].Items {
			if it.Label == label {
				if err := s.e.RunMenuSection(favPkg, "recent", it.ID); err != nil {
					t.Fatal(err)
				}
				return
			}
		}
		t.Fatalf("no menu entry %q in %s", label, labels())
	}

	// the open world with a map docked left: saved as Combat
	place("mush", "left", 0.4)
	msg("mush", map[string]any{"op": "save", "name": "Combat"})
	wait("Combat saved", func() bool { return names("mush") == "Combat" })
	wait("Combat in the menu, checked", func() bool { return labels() == "*Combat" })

	place("mush", "right", 0.3)
	msg("mush", map[string]any{"op": "save", "name": "RP"})
	wait("RP saved", func() bool { return names("mush") == "Combat,RP" })
	wait("RP is the one in effect", func() bool { return strings.Contains(labels(), "*RP") })

	// load from the menu (the same entries Quick access lists)
	click("Combat")
	wait("Combat applied to the open world", func() bool {
		p := profile("mush")
		return strings.Contains(p, `"left"`) && !strings.Contains(p, `"right"`)
	})
	wait("the checkmark moved, Combat first", func() bool { return strings.HasPrefix(labels(), "*Combat") })
	t.Logf("save and load ok: menu %s", labels())

	// presets
	msg("mush", map[string]any{"op": "load", "name": "Compact (preset)"})
	wait("Compact applied", func() bool { return strings.Contains(profile("mush"), "0.18") })
	msg("mush", map[string]any{"op": "load", "name": "Minimal (preset)"})
	wait("Minimal applied", func() bool { return strings.Contains(profile("mush"), `"hiddenByUser":true`) })
	msg("mush", map[string]any{"op": "load", "name": "Default (preset)"})
	wait("Default applied", func() bool { return profile("mush") == "{}" })

	// rename and delete
	msg("mush", map[string]any{"op": "rename", "name": "RP", "to": "Roleplay"})
	wait("renamed", func() bool { return strings.Contains(names("mush"), "Roleplay") && !strings.Contains(","+names("mush")+",", ",RP,") })
	msg("mush", map[string]any{"op": "remove", "name": "Roleplay"})
	wait("deleted", func() bool { return !strings.Contains(names("mush"), "Roleplay") })
	msg("mush", map[string]any{"op": "save", "name": "Minimal"})
	wait("a preset's name is refused, with the reason posted to the window", func() bool {
		for _, d := range s.posted() {
			if d["error"] == "That name belongs to a preset." {
				return true
			}
		}
		return false
	})

	// the slash command, typed in the world
	place("mush", "bottom", 0.25)
	s.e.PlayerSend("mush", "/favlayouts save Typed")
	wait("saved by the command", func() bool { return strings.Contains(names("mush"), "Typed") })

	// a world whose Use Layout is Night (and Use my layout anyway) connects
	p := &wm.Profile{}
	p.DockTo("pkg:x/map", "top", wm.Depth{Frac: 0.2})
	if err := wm.SaveProfile(s.e.layoutsPath("other"), "other", "Night", "gui", p, nil, time.Now()); err != nil {
		t.Fatal(err)
	}
	var opts string
	for _, f := range s.e.WorldFields() {
		if f.ID == "layout" {
			for _, o := range f.Options {
				opts += o.Label + "|"
			}
			if f.Label != "Use Layout" {
				t.Fatalf("field %+v", f)
			}
		}
	}
	if !strings.Contains(opts, "Combat|") || !strings.Contains(opts, "Compact (preset)|") {
		t.Fatalf("options %s", opts)
	}
	connect("other")
	wait("Night applied on connect", func() bool { return strings.Contains(profile("other"), `"top"`) })
	wait("the menu follows the world, Night checked", func() bool { return strings.Contains(labels(), "*Night") })

	// without "anyway" and without GMCP+ screens it is applied too, after the short wait
	_ = rec.SetWorldExt("other", favPkg+".anyway", false)
	place("other", "right", 0.3)
	_ = s.e.Do(func() { s.e.worldEvent("world.connected", "other") })
	wait("Night applied after the GMCP+ wait", func() bool {
		p := profile("other")
		return strings.Contains(p, `"top"`) && !strings.Contains(p, `"right"`)
	})

	// the footer opens the window
	if err := s.e.RunMenuSection(favPkg, "recent", "manage"); err != nil {
		t.Fatal(err)
	}
	wait("the window is shown", func() bool { return len(s.r.named("screen-show")) > 0 })
}
