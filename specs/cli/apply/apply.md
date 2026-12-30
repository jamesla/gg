# apply

creates a apply subcommand callable via `gg apply` that plans and then generates

## 1. requirements
- 1.1 if `gg state ls` lists added or modified specs, runs `gg plan --fix` first
- 1.2 runs the generate skill
  - 1.2.1 generates src from specs
  - 1.2.2 runs evals, bdds and unit tests and rebuilds if necessary until passing
  - 1.2.3 builds app
- 1.3 includes a hook that prevents the generate skill from writing to ./specs
- 1.4 when generating without --verbose, outputs as per contents of template `./output.tpl`
- 1.5 refuses to generate any code if any specs are missing a bdd
- 1.6 is allowed to write to the project README
- 1.7 upon failure, outputs as per `./failure-output.tpl`, overriding 1.4
- 1.8 stops without generating when plan fails, unless --force is given
- 1.9 gives a progress overview every 5 minutes
- 1.10 coding guidelines
  - 1.10.1 100% unit test coverage
  - 1.10.2 src follows twelve-factor app principles
  - 1.10.3 never implements scripts unless the human has specifically requested it
  - 1.10.4 all code lives in ./src
  - 1.10.5 ensure readme fully documents the system in enough detail that the project could be open sourced
  - 1.10.6 never implements options not listed in a feature's options section
  - 1.10.7 a skill has evals only for its spec's eval items, each naming its item; a skill whose spec has none needs no evals
  - 1.10.8 each eval stays within the configured token limit
  - 1.10.9 skills use progressive disclosure
  - 1.10.10 does not use the claude code cli
  - 1.10.11 each feature lives in its own ./src folder with its tests, and entry files (e.g. `index.ts`) only wire features together
  - 1.10.12 evals and bdds run against stubbed endpoints, never real ones
  - 1.10.13 src and unit tests that implement a spec item reference it in a comment by the id its bdd uses, e.g. `spec: cli-plan-plan-1.21`
  - 1.10.14 unit tests, bdds and evals run only through `gg test`
- 1.11 runs only the tests of specs with planned or removed items, unless --full-regression-suite is given
- 1.12 fails when the generate skill ends without its summary line
- 1.13 does not end while tests it started are still running
- 1.14 on success marks every planned item applied via `gg state add --applied`; on failure leaves them planned
- 1.15 for each removed item, removes the src, unit tests and bdds that reference only it, then removes it from the lockfile via `gg state rm`
- 1.16 fails when src, outside string literals, references a spec item that is neither in the specs nor removed in the lockfile
- 1.17 when run interactively (stdin and stdout are a tty), once done prints `press any key to continue` to stderr and waits for a key before exiting
- 1.18 once any key, ctrl+c included, is pressed, ends the prompt's line and exits with apply's exit code
- 1.19 when not run interactively, exits without waiting

## 2. evals
- 2.1 scaffolds a new app (using mktemp), adds a new feature and `gg apply` is successful
- 2.2 verifies that generate output matches `./output.tpl` on success and `./failure-output.tpl` on failure
- 2.3 notifies herdr when working and when done
- 2.4 can update the project README
- 2.5 ensure coding follows the coding guidelines requirements from 1.10
- 2.6 ensure that the generate skill can not modify ./specs under any conditions
- 2.7 the app generated in 2.1 reports 100% unit test coverage when its unit tests run
- 2.8 the app generated in 2.1 reads its config from environment variables and logs to stdout
- 2.9 `gg apply` exits non-zero when the agent stops without a summary
- 2.10 after a standalone `gg plan` then `gg apply`, the planned spec is generated and `gg state ls` lists nothing
- 2.11 applies a project, deletes one spec item, applies again, and no file references that item and `gg state ls --all` no longer lists it
- 2.12 applies a project, deletes a whole spec file, applies again, and no file references any of its items and `gg state ls --all` no longer lists them
- 2.13 runs `gg apply` interactively and, once apply has finished, gg prints `press any key to continue` and waits for a key
- 2.14 presses a key and gg exits with apply's exit code, the shell is back in the foreground
- 2.15 runs `gg apply` with stdout piped and gg exits with its exit code without waiting for a key

## 3. options
- 3.1 --force
  - 3.1.1 generates even if plan changes are outstanding
- 3.2 --verbose
  - 3.2.1 logs all output
- 3.3 --full-regression-suite
  - 3.3.1 runs all tests (takes a long time)
