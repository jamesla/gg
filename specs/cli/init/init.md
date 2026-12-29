# init

creates a init subcommand callable via `gg init` with the purpose of initialising a new gg project

## 1. requirements
- 1.1 creates `./specs/specs.md` with the content in `./specs.md.tpl`
- 1.2 where a project specs directory is created with no features, it scaffolds a `board` feature via `gg scaffold feature board` whose spec is a working example of the simplest possible trello board in as few spec lines as possible
- 1.3 if some initialisation components (IE `./specs` or `.gg.yaml`) already exist, `gg init` creates only the missing ones
- 1.4 creates `./CLAUDE.md` so other agents don't modify source
- 1.5 refuses to run outside a git repository

## 2. evals
- 2.1 initialises a new app (via mktemp) and ensures `./specs/specs.md` is created successfully
- 2.2 initialises a new app (via mktemp) and ensures `.gg.yaml` and `CLAUDE.md` are created
