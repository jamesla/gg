# ls

creates a state subcommand callable via `gg state ls` used for viewing specs status.

## 1. requirements
- 1.1 outputs each spec item's state against the lockfile
- 1.2 without `--all`, hides applied items
- 1.3 outputs as per `./output.tpl`

## 2. evals
- 2.1 can list spec state
- 2.2 can list spec state including applied

## 3. options
- 3.1 --all
  - 3.1.1 shows all including applied
