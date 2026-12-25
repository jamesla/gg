# generate

creates a generate subcommand callable via `gg generate` via a combination of cli and calling pi agent sdk to generate the code

## 1. requirements
- 1.1 refuses to generate if there are added or modified specs, advises to run lint first
- 1.2 runs the generate skill
  - 1.2.1 generates bdds from specs
  - 1.2.2 generates src from specs
  - 1.2.3 runs bdds against src and loops until all pass
  - 1.2.4 runs `make build` 
  - 1.2.5 runs `make evals` and rebuilds if necessary until passing
- 1.3 includes a hook that prevents the generate skill from writing to ./specs
- 1.4 when generating without --verbose, outputs as per contents of template `./output.tpl`

## 2. evals
- 2.1 verifies that generate output matches `./output.tpl`

## 3. options
- 3.1 --force
  - generates even if linting changes are outstanding
- 3.2 --verbose
  - 3.2.1 logs all output
