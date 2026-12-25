# evals

custom test harness to run evals

## 1. testing steps
- 1.1 create tmp location via mktemp
- 1.2 initialise gg via `gg init`
- 1.3 add a feature via `gg scaffold my-new-feature`
- 1.4 add specs for a hello world app to the scaffolded file
- 1.5 run `gg lint --fix` until no fixes are suggested
- 1.6 run `gg generate` and check it succeeds
- 1.7 the steps run the built gg binary against the real model
- 1.8 shows a table of which evals in section 2 passed and failed

## 2. evals
- 2.1 verifies that generate output matches spec
- 2.2 the evals are a standalone harness in `evals/`, separate from the bdd suite
