# plan

creates a plan subcommand callable via `gg plan`

## 1. requirements
- 1.1 runs the plan skill non-interactively and reads its json output
- 1.2 prompts the user to accept (y), reject (n) or accept all (a) suggested changes
- 1.3 applies accepted changes without claude
- 1.4 updates the lockfile via `gg state add`/`gg state rm`
- 1.5 adds an item to the lockfile when its replacement is accepted
- 1.7 adds every drifted item without a suggested change to the lockfile
- 1.8 includes hook to prevent plan skill from editing ./specs, ./src or ./test
- 1.9 the plan skill
  - 1.9.1 checks only drifted specs, as listed by the running gg's `gg state ls`
  - 1.9.2 checks contradictions against existing specs
  - 1.9.3 checks for overlaps against existing specs
  - 1.9.4 checks for wording that can be simplified
  - 1.9.5 checks each spec 5 times
  - 1.9.6 reports an item when at least 3 runs flag it
  - 1.9.7 includes a hook that rejects output that does not match the schema in `./plan-output.json.tpl`
  - 1.9.8 outputs an item reported under 1.9.6 only when its suggestedFix passes the checks in at least 4 runs
  - 1.9.9 reruns a run that errors or whose output the hook in 1.9.7 rejects
  - 1.9.10 outputs only a json array matching the schema described in `./plan-output.json.tpl`
  - 1.9.11 checks the target application's specs for overlaps and contradictions with gg's inbuilt specs; an item that explicitly overrides an inbuilt spec is not a contradiction
  - 1.9.12 checks for misnumbering of specs, including a number used twice in one file
  - 1.9.13 flags an item that holds two behaviours, as one eval cannot show both
- 1.10 writes nothing to stdout but the format described in `./output.tpl`
- 1.11 writes nothing to stderr unless plan fails
- 1.12 ensures that feature specs all match the format in `../scaffold/feature/feature.tpl`
- 1.13 generates a bdd from the specs for each spec that no bdd covers
- 1.14 each bdd links back to the spec it covers via naming convention
- 1.15 repeats until `gg state ls` lists no added or modified items other than those with a rejected change
- 1.16 a rejected change leaves its item drifted for the user to edit by hand
- 1.17 names each rejected item when it exits
- 1.18 exits zero only when `gg state ls` lists no added or modified items
- 1.19 applies a change only to the item the skill identified, never to another item with the same number
- 1.20 leaves items whose spec no longer exists in the lockfile as removed, for `gg apply` to clean up
- 1.21 ends its stdout, on success or failure, with the output of `gg state ls`
- 1.22 updates the bdd scenarios of modified items and adds scenarios for added items
- 1.23 a fix can replace one item with several (e.g. splitting an item flagged under 1.9.13)
- 1.24 writes a prompt for each eval item that has none to `tests/evals/evals.json`, naming the item as bdd tags do

## 2. evals
- 2.1 can succesfully plan spec file with no issues
- 2.2 planer detects issue with feature spec not matching the format
- 2.3 accepting a suggested change updates the change into the lockfile
- 2.4 plans a project (via mktemp) whose spec file restarts numbering under each heading and states one item twice, accepts every change, and when plan exits zero `gg state ls` lists no added or modified items
- 2.5 can not edit `./specs` dir
- 2.6 can not edit `./src` dir
- 2.7 can not edit `./test` dir
- 2.8 user is presented with a y/n/a prompt for each suggested change
- 2.9 user can accept changes
- 2.10 user can reject changes
- 2.11 plan output matches `./output.tpl`
- 2.12 plan output outputs everything with --verbose
- 2.13 only provides auto suggestions when --fix flag is provided
- 2.14 notifies herdr when working and when done or needs input
- 2.15 rejecting a change makes plan exit non-zero and leaves that item listed by `gg state ls`
- 2.16 accepting a deletion in a file with repeated item numbers leaves the other items locked
- 2.17 plan output ends with the output of `gg state ls`, on a clean plan and on one with a rejected change
- 2.18 accepting a fix that splits an item holding two behaviours into two items leaves both locked

## 3. options
- 3.1 (no flag)
  - 3.1.1 runs without suggesting fixes
- 3.2 --fix
  - 3.2.1 suggests fixes
- 3.3 --verbose
  - 3.3.1 logs all output, overriding 1.10 and 1.11
