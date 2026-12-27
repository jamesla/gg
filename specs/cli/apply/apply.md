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
  - 1.10.3 never implements scripts
  - 1.10.4 all code lives in ./src (including eval harness)
  - 1.10.5 ensure readme fully documents the system in enough detail that the project could be open sourced
  - 1.10.6 never implements options not listed in a feature's options section
  - 1.10.7 skills follow the agentskills.io format, including evals
  - 1.10.8 each skill eval consumes under 5000 tokens
  - 1.10.9 skills use progressive disclosure
  - 1.10.10 does not use the claude code cli
  - 1.10.11 in ./src use feature grouped folder structure

## 2. evals
- 2.1 scaffolds a new app (using mktemp), adds a new feature and `gg apply` is successful
- 2.2 verifies that generate output matches `./output.tpl` on success and `./failure-output.tpl` on failure
- 2.3 notifies herdr when working and when done
- 2.4 can update the project README
- 2.5 ensure coding follows the coding guidelines requirements from 1.10
- 2.6 ensure that the generate skill can not modify ./specs under any conditions

## 3. options
- 3.1 --force
  - generates even if plan changes are outstanding
- 3.2 --verbose
  - 3.2.1 logs all output
