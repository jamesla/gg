# test

custom test harness to run evals, bdd and unit tests

## 1. requirements
- 1.1 runs bdds, evals and unit tests, streaming output as per `./output.tpl`
- 1.2 deletes the temporary files tests create once they complete
- 1.3 the test runners are compiled into the binary, so projects using gg need no other dependencies to run their tests
  - 1.3.1 bdds run through cucumber's programmatic api (`@cucumber/cucumber/api`)
  - 1.3.2 unit tests run with the bun runtime, as `bun test` does
  - 1.3.3 a project's step definitions import `@cucumber/cucumber` and its unit tests import `bun:test` without the project installing either
  - 1.3.5 results and output stay the same as when the project had cucumber and bun installed
- 1.4 when an eval fails, reports why it failed

## 2. evals
- 2.1 runs `gg test` and verifies its output matches `./output.tpl`

## 3. options
- 3.1 `--evals` runs only evals; test it without running the full test suite
- 3.2 `--bdd` runs only bdds; test it without running the full test suite
- 3.5 `--spec` used with a test type option, runs only that spec's tests; test it without running the full test suite
- 3.6 `--unit` runs only unit tests; test it without running the full test suite
