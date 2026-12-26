$ gg apply

⏺ gg state ls reports 2 added items, so only specs/plan/plan.md and specs/state/ls/ls.md need regenerating.
⏺ specs/plan/plan.md 1.9 is new, so I'll add its src.
⏺ The bdd for 1.9 passes, but the scenario for specs/state/ls/ls.md 1.3 now fails.
⏺ Making 1.3 pass breaks 1.9 again, so the two items cannot both be satisfied.
⏺ The same failure survived three attempts, so I'm stopping.

  # conflict
  specs/plan/plan.md:14      1.9  locks every item that passes plan, including unchanged ones
  specs/state/ls/ls.md:9     1.3  lists an item as added until `gg state add` is run for it
  why: 1.9 locks items without `gg state add`, so 1.3 can never list them as added.
  failing: tests/bdd/features/state/ls/ls.feature: gg state ls lists added items

  # unsatisfiable
  specs/apply/apply.md:11    1.4  when generating without --verbose, outputs as per contents of template `./output.tpl`
  why: `./output.tpl` has no failure case, so there is nothing to match the output against.
  failing: tests/bdd/features/apply/apply.feature: gg apply shows the failing specs

Generate: failure. 1 specs generated, 3 files changed, 41 scenarios passed, 2 failed, 3 iterations.
