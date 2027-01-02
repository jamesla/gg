# test

custom test harness to run evals, bdd and unit tests

## 1. requirements
- 1.1 runs bdds, units and evals
- 1.2 bundles its dependencies so downstream projects need no test runner
- 1.3 runs tests in parallel
- 1.4 outputs as per `./output.tpl`

## 2. evals
- 2.1 runs `gg test` and verifies its output matches `./output.tpl`
- 2.2 runs `gg test` on a project with one marked and one unmarked eval and the warning lists only the marked one
- 2.3 runs `gg test --evals` on a project with one eval item and no other setup, and the item is run and graded
- 2.4 runs `gg test --unit --bdd` in a fresh project with no test runner installed and both suites pass

## 3. options
- 3.1 `--evals` runs only evals
- 3.2 `--bdd` runs only bdds
- 3.3 `--spec` runs only a single test
- 3.4 `--unit` runs only unit tests
