# init

creates a init subcommand callable via `gg init` with the purpose of initialising a new gg project

## 1. requirements
- 1.1 creates `./specs/specs.md` with the content in `./specs.md.tpl`
- 1.2 when `./specs` has no features, scaffolds a `board` feature via `gg scaffold feature board` whose spec is the simplest possible trello board
- 1.3 creates only missing initialisation components
- 1.4 creates `./CLAUDE.md` with the content in `./CLAUDE.md.tpl` so other agents don't modify source
- 1.5 refuses to run outside a git repository

## 2. evals
- 2.1 initialises a new app (via mktemp) and ensures `./specs/specs.md` is created successfully
- 2.2 initialises a new app (via mktemp) and ensures `.gg.yaml` is created
- 2.3 initialises a new app (via mktemp) and ensures `CLAUDE.md` is created
