// SPDX-License-Identifier: GPL-3.0-or-later

// Command buildui bundles a TypeScript library, <lib>/src/index.ts, into the ES module
// <lib>/files/<lib>.js with esbuild's Go API (no Node needed): go run ./tools/buildui [lib]
// (default wpmu-ui).
package main

import (
	"fmt"
	"os"
	"regexp"

	"github.com/evanw/esbuild/pkg/api"
)

var banners = map[string]string{
	"wpmu-ui":  "the WaypointMU UI API",
	"cmcp-0.2": "the CMCP 0.2 client extension",
}

func main() {
	lib := "wpmu-ui"
	if len(os.Args) > 1 {
		lib = os.Args[1]
	}
	what, ok := banners[lib]
	if !ok || !regexp.MustCompile(`^[a-z0-9.-]+$`).MatchString(lib) {
		fmt.Fprintf(os.Stderr, "buildui: unknown library %q\n", lib)
		os.Exit(2)
	}
	r := api.Build(api.BuildOptions{
		EntryPoints:   []string{lib + "/src/index.ts"},
		Outfile:       lib + "/files/" + lib + ".js",
		Bundle:        true,
		Format:        api.FormatESModule,
		Target:        api.ES2020,
		Write:         true,
		LegalComments: api.LegalCommentsNone,
		Banner:        map[string]string{"js": "// SPDX-License-Identifier: GPL-3.0-or-later\n// " + lib + ": " + what + " (built from " + lib + "/src; do not edit)."},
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
