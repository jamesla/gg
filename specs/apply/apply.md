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

## 2. evals
- 2.1 scaffolds a new app (using mktemp), adds a new feature and `gg apply` is successful
- 2.2 verifies that generate output matches `./output.tpl` on success and `./failure-output.tpl` on failure
- 2.3 notifies herdr when working and when done
- 2.4 can update the project README

## 3. options
- 3.1 --force
  - generates even if plan changes are outstanding
- 3.2 --verbose
  - 3.2.1 logs all output
