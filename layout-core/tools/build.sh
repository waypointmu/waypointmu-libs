#!/bin/sh
# Builds the library module the package ships, files/lib/layout-core.js, from src/. Needs bun; no downloads.
set -eu
cd "$(dirname "$0")/.."
mkdir -p files/lib
bun build src/index.ts --format=esm --target=browser --outfile=files/lib/layout-core.js \
  --banner='// SPDX-License-Identifier: GPL-3.0-or-later
// layout-core for WaypointMU (built from src/ by tools/build.sh; do not edit).'
cp LICENCE files/LICENCE
