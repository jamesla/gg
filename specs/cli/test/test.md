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
- 1.5 an eval or bdd whose result depends on how a stubbed endpoint would really behave (e.g. what the model generates, how herdr shows a status) is marked as such where it is defined
- 1.6 after the results, warns that the marked tests that ran may not be representative, listing each, as per `./output.tpl`
- 1.7 the bdds and evals run against the gg built from the project, never one named by a `GG_BIN` inherited from the gg running them
- 1.8 the deletion in 1.2 succeeds even when tests leave read-only files
- 1.9 runs each item of every spec file's evals section with the project's eval command
- 1.12 grades each eval it runs
- 1.10 when failed evals share a number, reports each one's reason separately
- 1.11 the grader sees every call, result and reply of the run in full

## 2. evals
- 2.1 runs `gg test` and verifies its output matches `./output.tpl`
- 2.2 runs `gg test` on a project with one marked and one unmarked eval and the warning lists only the marked one

## 3. options
- 3.1 `--evals` runs only evals; test it without running the full test suite
- 3.2 `--bdd` runs only bdds; test it without running the full test suite
- 3.5 `--spec` used with a test type option, runs only that spec's tests; test it without running the full test suite
- 3.6 `--unit` runs only unit tests; test it without running the full test suite
