$ gg apply

⏺ gg state ls reports 2 planned items, so only specs/plan/plan.md and specs/state/ls/ls.md need regenerating.
⏺ specs/plan/plan.md 1.9 is new, so I'll add its src.
⏺ A scenario for specs/plan/plan.md 1.8 expects plan to carry on after a rejection, which 1.8 forbids, so I'll rewrite the scenario.
⏺ The bdd for 1.9 passes, but the scenario for specs/state/ls/ls.md 1.3 now fails.
⏺ Making 1.3 pass breaks 1.9 again, so the two items cannot both be satisfied.
⏺ The same failure survived <n> attempts, so I'm stopping.

Generate: failure. 1 specs generated, 3 files changed, 41 scenarios passed, 2 failed, <n> iterations.

2 specs need you before this can pass:

1. specs/plan/plan.md 1.9 and specs/state/ls/ls.md 1.3
   These contradict each other: 1.9 locks items without `gg state add`, and 1.3 says they stay added until it runs.
   Pick which one is right and change the other.

2. specs/apply/apply.md 1.4
   It points at `./output.tpl`, which has no failure example to match against.
   Add a failure example to the template.

Then run `gg plan` and `gg apply`.
