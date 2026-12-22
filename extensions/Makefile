# The desktop installers target x64. Both builds can run on the same host.
.DEFAULT_GOAL := linux
.PHONY: linux windows check

# On Linux the repository's development image also supplies Node and Go.
ifneq ($(OS),Windows_NT)
ifeq ($(shell command -v go >/dev/null && command -v node),)
USE_DEV := yes
endif
endif

ifeq ($(USE_DEV),yes)
linux windows check:
	../dev make -C extensions $@
else
linux windows:
	node build.mjs $@

check:
	$(if $(shell gofmt -l mcp internal),$(error Run gofmt -w mcp internal))
	go vet ./...
endif
