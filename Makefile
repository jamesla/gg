build:
	nix build

test: build
	nix develop -c result/bin/gg test

evals: build
	nix develop -c result/bin/gg test --evals

.PHONY: build test evals
