# generate

creates a generate subcommand callable via `gg generate` via a combination of cli and calling pi agent sdk to generate the code

## 1. requirements
- 1.1 refuses to generate if there are added or modified specs, advises to run lint first
- 1.2 runs the generate skill

## 2. optional flags
- 2.1 --force
  - generates even if linting changes are outstanding
- 2.2 --verbose
  - 2.2.1 logs all output

## 3. output
- 3.1 when generating without --verbose, outputs only ⏺-prefixed progress lines, then the summary line of the claude generate skill, e.g.:
```
⏺ gg state show reports 3 added and 1 modified item, so only specs/gg/lint.md and
pecs/gg/state.md need regenerating.
⏺ specs/gg/lint.md 1.7 is new and has no scenario yet, so I'll add one to
ests/bdd/features/gg/lint.feature before touching src.
⏺ The existing scenario for 1.5 already covers the accepted-replacement path, so 1.7
nly needs the case where an item has no suggested change.
⏺ The bdd for 1.7 fails as expected: the item still shows as added after a clean lint
un.
⏺ The lock function only walks the fixes, so it never sees items that passed. It needs
he drifted set from before the run.
⏺ Taking the snapshot after fixes are applied would lock the rewritten text of rejected
tems too, so the drifted set has to exclude anything
with a suggested change.
⏺ 1.7 passes now, but the 2.1 output scenario fails: the summary line counts the newly
ocked items as previously passing.
⏺ The bdd example was stale (the skill correctly shows the new flag), so the bdd is
hat needs updating.
⏺ specs/gg/state.md 3.2.1 changed wording only, so the existing step definitions still
atch and no src change is needed.
⏺ Two scenarios share the same temp project and the second one sees the first one's
ockfile. Giving each scenario its own directory.
⏺ All 42 scenarios pass. Running the unit tests once more to confirm the lock changes
idn't break ordering.
⏺ Unit tests pass, so the generated src and bdds match the specs.
⏺ <progress message>
⏺ <progress message>
⏺ <progress message>

Generate: success. <n> specs generated, <n> files changed, <n> scenarios passed, <n> failed, <n> iterations.
```

## 4. generate skill
- 4.1 generates bdds from specs
- 4.2 generates src from specs
- 4.3 runs bdds against src and loops until all pass
- 4.4 runs `make build` 
- 4.5 runs `make evals` and rebuilds if necessary until passing

## 5. hooks
- 5.1 includes a hook that prevents the generate skill from writing to ./specs
