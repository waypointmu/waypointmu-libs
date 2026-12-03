// SPDX-License-Identifier: GPL-3.0-or-later

// Command buildui bundles wpmu-ui/src (TypeScript) into the ES module wpmu-ui/files/wpmu-ui.js
// with esbuild's Go API (no Node needed): go run ./tools/buildui
package main

import (
	"fmt"
	"os"

	"github.com/evanw/esbuild/pkg/api"
)

func main() {
	r := api.Build(api.BuildOptions{
		EntryPoints:   []string{"wpmu-ui/src/index.ts"},
		Outfile:       "wpmu-ui/files/wpmu-ui.js",
		Bundle:        true,
		Format:        api.FormatESModule,
		Target:        api.ES2020,
		Write:         true,
		LegalComments: api.LegalCommentsNone,
		Banner:        map[string]string{"js": "// SPDX-License-Identifier: GPL-3.0-or-later\n// wpmu-ui: the WaypointMU UI API (built from wpmu-ui/src; do not edit)."},
	})
	for _, m := range append(r.Errors, r.Warnings...) {
		loc := ""
		if m.Location != nil {
			loc = fmt.Sprintf("%s:%d: ", m.Location.File, m.Location.Line)
		}
		fmt.Fprintln(os.Stderr, loc+m.Text)
	}
	if len(r.Errors) > 0 {
		os.Exit(1)
	}
}
