# init

creates a init subcommand callable via `gg init` with the purpose of initialising a new gg project

## 1. requirements
- 1.1 creates `./specs/specs.md` with the content in `./specs.md.tpl`

## 2. evals
- 2.1 initialises a new app (via mktemp) and ensures `./specs/specs.md` is created successfully
