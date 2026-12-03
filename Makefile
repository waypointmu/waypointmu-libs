# Release a library: make release LIB=tf-lib VERSION=5.0.8 KEY=~/.config/waypointmu/keys/registry-2026.key
WPMUPKG ?= wpmupkg
KEYID ?= registry-2026
REPO := itsnotyoutoday/waypointmu-libs

.PHONY: release pack ui
pack:
	@test -n "$(LIB)" -a -n "$(VERSION)" || { echo "LIB and VERSION are required"; exit 2; }
	@test ! -e $(LIB)/files/manifest.json || { echo "$(LIB)/files/manifest.json: a .wpk writes its own manifest.json; keep the library's elsewhere"; exit 2; }
	@mkdir -p dist
	$(WPMUPKG) pack -id $(LIB) -version $(VERSION) -kind library -lang $$(cat $(LIB)/LANG) -licence "$$(cat $(LIB)/LICENCE)" \
	  -repo https://github.com/$(REPO) -commit $$(git rev-parse HEAD) -out dist/$(LIB)-$(VERSION).wpk $(LIB)/files > dist/$(LIB)-$(VERSION).json
	@cat dist/$(LIB)-$(VERSION).json

release: pack
	@test -n "$(KEY)" || { echo "KEY is required"; exit 2; }
	@git diff --quiet HEAD -- $(LIB)/files || { echo "$(LIB)/files has uncommitted changes"; exit 2; }
	gh release create $(LIB)-v$(VERSION) dist/$(LIB)-$(VERSION).wpk -R $(REPO) --title "$(LIB) $(VERSION)" --notes "$(LIB) $(VERSION); see $(LIB)/README.md"
	python3 scripts/add_release.py $(LIB) $(VERSION) dist/$(LIB)-$(VERSION).json $$(git rev-parse HEAD)
	$(WPMUPKG) sign -key $(KEY) -id $(KEYID) $(LIB)/owner.json

# Build wpmu-ui (TypeScript -> wpmu-ui/files/wpmu-ui.js) with esbuild's Go API; no Node needed.
.PHONY: ui
ui:
	GOWORK=off go run ./tools/buildui

# Build the CMCP 0.2 client extension (cmcp-0.2/src -> cmcp-0.2/files/cmcp-0.2.js).
.PHONY: cmcp-0.2
cmcp-0.2:
	GOWORK=off go run ./tools/buildui cmcp-0.2
