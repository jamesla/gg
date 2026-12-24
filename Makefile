build:
	nix build

test:
	claude -p /e2e

.PHONY: build test
