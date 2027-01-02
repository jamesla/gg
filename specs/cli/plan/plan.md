# plan

creates a plan subcommand callable via `gg plan`

## 1. requirements
- 1.1 ensures the spec file
  - 1.1.1 matches our format `../scaffold/feature/feature.tpl`
  - 1.1.2 has no misnumbered items
- 1.2  checks ./specs vs specs.lock and finds drift
  - 1.2.1 adds new spec items to state via `gg state add`
- 1.3 never writes `specs.lock` directly
- 1.4 outputs only the lines `./output.tpl` shows
- 1.5 halts if `gg state add` rejects a spec
- 1.6 writes each line of `./output.tpl` as its step starts or finishes

## 2. evals
- 2.1 shows error when specfile doesn't match the format
- 2.2 shows error when specfile contains misnumbered specs
- 2.3 adds specs without editing lockfile directly
- 2.4 leaves removed specs in the lockfile
- 2.5 output matches `./output.tpl`
- 2.6 `gg plan` output streams as each step runs
- 2.7 `gg plan` halts when a spec fails to add

## 3. options
- 3.1 --verbose
  - 3.1.1 logs all output
