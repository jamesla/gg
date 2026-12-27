# test

custom test harness to run evals, bdd and unit tests

## 1. requirements
- 1.1 runs bdds, evals and unit tests, streaming output as per `./output.tpl`
- 1.2 deletes the temporary files tests create once they complete

## 2. evals
- 2.1 runs `gg test` and verifies its output matches `./output.tpl`

## 3. options
- 3.1 `--evals` runs only evals; test it without running the full test suite
- 3.2 `--bdd` runs only bdds; test it without running the full test suite
- 3.3 `--unit` runs only unit tests; test it without running the full test suite

