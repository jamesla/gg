# rm

creates a state subcommand callable via `gg state rm` used for removing specs to lockfile.

## 1. requirements
- 1.1 removes a spec from the lockfile when required
- 1.2 refuses a number its file repeats unless `--path` is given

## 2. evals
- 2.1 can remove a spec from the lockfile via `gg state rm ...`
- 2.2 can remove one item of a repeated number via `gg state rm ... --path ...`, leaving the others locked
- 2.3 fails on a repeated number without `--path`

## 3. options
- 3.1 --path
  - 3.1.1 names the headings and parent items the item sits under, joined with `>`, e.g. `'plan > 1. requirements > 1.9'`
