# apply

creates a apply subcommand callable via `gg apply` that plans and then generates

## 1. requirements
- 1.1 reads `specs.lock` and implements planned specs using the following coding standards:
  - 1.1.1 100% unit test coverage
  - 1.1.2 src follows twelve-factor app principles
  - 1.1.3 never implements scripts unless the human has specifically requested it
  - 1.1.4 code lives in `./src`
  - 1.1.5 readme documents the system well enough to open source it
  - 1.1.6 never implements options not listed in a feature's options section
  - 1.1.7 each eval stays within the configured token limit
  - 1.1.8 any skills written use progressive disclosure
  - 1.1.9 evals and bdds run against stubbed endpoints, never real ones
  - 1.1.10 src, unit tests and evals reference the spec item they implement in a comment by its id, e.g. `spec: cli-plan-plan-1.4`
  - 1.1.11 unit tests, bdds and evals run only through `gg test`
  - 1.1.12 tests live in `./tests`
- 1.2 gives a progress update every 5 minutes
- 1.3 reworks code until tests pass or the configured iteration limit is reached
- 1.4 refuses to start if `gg state ls` lists added or modified specs
- 1.5 only outputs as per `./output.tpl` or `./failure-output.tpl`
- 1.6 on finish, waits for a keypress before exiting
- 1.7 runs only the tests of specs with planned or removed items, unless --full-regression-suite is given
- 1.8 prevents the agent writing to `./specs`
- 1.9 on success marks every planned item applied via `gg state add --applied`
- 1.10 reports success when all specs are implemented and tests passing
- 1.11 on success removes every removed item via `gg state rm`
- 1.12 before generating, writes bdds, evals and step definitions for planned items that have none
- 1.13 removes the bdds, evals and step definitions of every item `gg state ls` lists as removed
- 1.14 before generating, rewrites bdds and step definitions contradicting a planned item or a file it references
- 1.15 regenerates deleted files rather than restoring them
- 1.16 when a bdd or step definition fails for a reason no implementation could fix, rewrites it without weakening what it asserts, then reruns

## 2. evals
- 2.1 scaffolds a new app (using mktemp), adds a new feature and `gg apply` is successful
- 2.2 output matches `./output.tpl` on success and `./failure-output.tpl` on failure
- 2.3 after adding a feature, the README describes it
- 2.4 the app generated in 2.1 has 100% unit test coverage
- 2.5 the app generated in 2.1 reads its config from environment variables
- 2.6 `gg apply` exits non-zero when the agent stops without a summary
- 2.7 after a standalone `gg plan` then `gg apply`, `gg state ls` lists nothing
- 2.8 after `gg apply`, every planned spec has bdds
- 2.9 after `gg apply`, every planned eval item has an eval


## 3. options
- 3.1 --force
  - 3.1.1 starts despite added or modified specs
- 3.2 --verbose
  - 3.2.1 logs all output
- 3.3 --full-regression-suite
  - 3.3.1 runs all tests
