# add

creates a state subcommand callable via `gg state add` used for adding specs to lockfile.

## 1. requirements
- 1.1 adds a spec to lockfile when required
- 1.2 refuses a number its file repeats unless `--path` is given

## 2. evals
- 2.1 can add a spec to lockfile via `gg state add ...` 
- 2.2 can add one item of a repeated number via `gg state add ... --path ...`, leaving the others unlocked
- 2.3 fails on a repeated number without `--path`

## 3. options
- 3.1 --path
  - 3.1.1 names the headings and parent items the item sits under, joined with `>`, e.g. `'plan > 1. requirements > 1.9'`
