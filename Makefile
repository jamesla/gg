build:
	nix build

evals: build
	nix develop -c bun evals/e2e.ts

.PHONY: build evals
