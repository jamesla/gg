# add

creates a state subcommand callable via `gg state add` used for adding specs to lockfile.

## 1. requirements
- 1.1 checks the proposed spec meets the following conditions
  - 1.1.1 doesn't contradict an existing spec
  - 1.1.2 doesn't overlap with an existing spec
  - 1.1.3 is worded in as few words as possible
  - 1.1.4 is not misnumbered
  - 1.1.5 doesn't contain more than one requirement
- 1.2 adds a spec to the lockfile as planned
- 1.3 gives the reason when it rejects a spec
- 1.4 when it rejects a spec, suggests the smallest change that would pass

## 2. evals
- 2.1 invalid specs are rejected with reason
- 2.2 valid specs are accepted and `specs.lock` updated appropriately

## 3. options
- 3.1 --path
  - 3.1.1 names the headings and parent items the item sits under, joined with `>`, e.g. `'plan > 1. requirements > 1.9'`
- 3.2 --applied
  - 3.2.1 marks the item applied instead of planned
