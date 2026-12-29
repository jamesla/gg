# add

creates a state subcommand callable via `gg state add` used for adding specs to lockfile.

## 1. requirements
- 1.1 adds a spec to the lockfile as planned
- 1.2 refuses a number its file repeats unless `--path` is given

## 2. evals
- 2.1 can add a spec to lockfile via `gg state add ...` 
- 2.2 can add one item of a repeated number via `gg state add ... --path ...`, leaving the others unlocked
- 2.3 fails on a repeated number without `--path`
- 2.4 `gg state add ... --applied` makes `gg state ls --all` list the item as applied

## 3. options
- 3.1 --path
  - 3.1.1 names the headings and parent items the item sits under, joined with `>`, e.g. `'plan > 1. requirements > 1.9'`
- 3.2 --applied
  - 3.2.1 marks the item applied instead of planned
