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
- 1.10 when failed evals share a number, reports each one's reason separately
- 1.11 the grader sees every call, result and reply of the run in full
- 1.12 grades each eval it runs
- 1.13 never runs an eval harness of the project's own
- 1.14 runs evals in parallel
- 1.15 fails an eval that used more tokens than the inbuilt limit, saying how many
- 1.16 names each eval by its spec and number, as bdd tags do (e.g. `cli-test-test-2.1`)
- 1.17 an eval the eval command declines to run (e.g. a disabled skill) is skipped, neither passed nor failed
- 1.18 an eval item is marked under 1.5 by ending its text with ` # stubbed`
- 1.19 with eval items and no eval command, fails saying so
- 1.20 an eval's prompt is the one the project's evals data gives for its item, else the item's text
- 1.22 the grader checks the run against the item
- 1.21 tells the eval command which spec and item it is running

## 2. evals
- 2.1 runs `gg test` and verifies its output matches `./output.tpl`
- 2.2 runs `gg test` on a project with one marked and one unmarked eval and the warning lists only the marked one
- 2.3 runs `gg test --evals` on a project with one eval item and an eval command, and the item is run and graded
- 2.4 runs `gg test --evals` on a project with eval items and no eval command, and it fails saying the command is missing
- 2.5 two failing evals with the same number in different spec files are each listed by spec name with their own reason
- 2.6 an eval passes when the evidence is past the first 400 characters of what the run wrote
- 2.7 an eval that goes over the token limit fails with the tokens it used
- 2.8 an eval the eval command declines is not counted as passed or failed

## 3. options
- 3.1 `--evals` runs only evals; test it without running the full test suite
- 3.2 `--bdd` runs only bdds; test it without running the full test suite
- 3.5 `--spec` used with a test type option, runs only that spec's tests; test it without running the full test suite
- 3.6 `--unit` runs only unit tests; test it without running the full test suite
