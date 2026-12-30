# gg

[![standard-readme compliant](https://img.shields.io/badge/readme%20style-standard-brightgreen.svg)](https://github.com/RichardLitt/standard-readme)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A spec driven development tool: you write numbered specs, gg generates the tests and the code.

You edit only the files under `specs/`. gg tracks which spec items have changed, checks them, writes a bdd for each one, and then has a coding agent generate `src` until the bdds, evals and unit tests pass.

```
specs -> bdd -> src
```

## Table of Contents

- [Background](#background)
  - [A Terraform-like workflow](#a-terraform-like-workflow)
  - [Regression free by construction](#regression-free-by-construction)
  - [Any tech stack](#any-tech-stack)
- [Install](#install)
- [Usage](#usage)
  - [Quickstart](#quickstart)
  - [Writing specs](#writing-specs)
  - [Commands](#commands)
  - [Spec state](#spec-state)
  - [Configuration](#configuration)
- [Maintainers](#maintainers)
- [Contributing](#contributing)
- [License](#license)

## Background

Working with a coding agent often turns into an argument. You explain what you want, it writes something close, you correct it, and the intent you agreed on lives only in a chat log that is gone next session. Existing spec driven frameworks help, but they are not robust enough: nothing stops the agent editing the spec to suit its code, and nothing tells you which parts of the spec the code no longer matches.

gg makes the specs the source of truth and enforces it, borrowing its workflow from [Terraform](https://developer.hashicorp.com/terraform) and its scaffolding and conventions from [Rails](https://rubyonrails.org).

### A Terraform-like workflow

Terraform keeps a state file that records what your infrastructure looked like when it was last applied, so it can tell you what has drifted. gg does the same for specs.

`specs.lock` is gg's state file. It holds a hash of every numbered spec item that has been checked and implemented, which locks the specs against the implementation: if a spec item's text changes, or a new item appears, its hash no longer matches and gg knows that item, and only that item, is out of step with the code.

The CLI follows the same shape, so it will feel familiar if you have used Terraform:

| Terraform | gg | What it does |
| --- | --- | --- |
| `terraform init` | `gg init` | Sets up a new project. |
| `terraform plan` | `gg plan` | Works out what drifted since the last apply and shows you what it would change, without touching the code. |
| `terraform apply` | `gg apply` | Makes the implementation match the specs. |
| `terraform state list` | `gg state ls` | Shows each item's state: added, modified, planned, applied or removed. |
| `terraform state rm` | `gg state add`, `gg state rm` | Edits the state by hand, without a model. |

Because only drifted items are checked and regenerated, a one line spec change costs a small plan and a small apply, not a rebuild of the whole project.

### Regression free by construction

The real problem with agent written code is not the first version, it is the tenth change. Ask an agent for a new feature and it will quietly break an old one, because nothing it can see tells it what the old one was supposed to do. Prompting an agent directly gives you no protection against this, and most spec driven frameworks do not either: they turn a spec into code, but nothing holds the code to every earlier spec afterwards.

gg is built so that a change cannot land unless everything specified before it still works.

gg never goes straight from a spec to code. Every change passes through the same pipeline:

```
spec -> bdd -> src -> bdd / evals / unit tests
```

1. **spec -> bdd.** Before any code is written, each spec item becomes Gherkin scenarios that link back to it by number. The scenarios cover what the item says should happen and the inverse cases: bad input, missing files, the flag left off, the command that should be refused.
2. **bdd -> src.** The agent generates `src` against those scenarios. It is blocked by a hook from writing to `specs/`, with its file tools or its shell, and whatever reaches `specs/` anyway, e.g. through a glob or a command run in the background, is reverted after each of its tool calls and once it is done, so it cannot change the requirements to suit its code, and `gg apply` refuses to generate at all while a spec item has no bdd.
3. **src -> tests.** The agent then runs all three suites and keeps fixing `src` until they pass: the bdds test each feature functionally from the outside, the evals run the built app end to end as each spec's `evals` section describes, and the unit tests cover the code itself.

That gives three properties which together are what make it regression free:

- **Every behaviour has a test that came first.** Each spec item has scenarios, including its failure cases, written before the code that satisfies them.
- **Every apply reruns everything.** A change to one feature runs the scenarios of every other feature, so a regression fails the same apply that introduced it and is fixed before the apply ends.
- **The tests cannot be bargained away.** The agent cannot edit the specs, and the lockfile shows any spec item that changed, so the bar only moves when you move it.

The guarantee is as strong as your specs: behaviour you never specified has no scenario and is not protected. Everything you did specify is, on every change, which is something neither prompting an agent nor a spec to code generator can promise.

### Any tech stack

gg has no opinion on what you build with. The tech stack is itself a spec: the first section of `specs/specs.md` lists it as numbered items, and the agent follows them like any other requirement.

```markdown
## 1. requirements
# tech stack
- 1.1 written in rust
- 1.2 uses nix flakes for local development and build
- 1.3 bdds are written in gherkin
- 1.4 100% unit test coverage
```

Change those lines to Go and Docker, Python and uv, or TypeScript and Bun, and that is what gets generated. The spec format, the lockfile and the plan and apply workflow are the same whatever is underneath. gg itself is written in TypeScript and generated from its own specs.

## Install

gg is packaged as a [Nix](https://nixos.org) flake. You need Nix with flakes enabled.

Run it without installing:

```sh
nix run github:jamesla/gg -- --help
```

Install it into your profile:

```sh
nix profile install github:jamesla/gg
```

## Usage

### Quickstart

```sh
mkdir hello && cd hello

gg auth                                      # sign in to your model provider, once
gg init                                      # creates .gg.yaml, specs/specs.md and an example board feature
gg scaffold feature hello-world              # creates specs/hello-world/hello-world.md
$EDITOR specs/hello-world/hello-world.md     # write the requirements

gg plan --fix                                # check the new specs, accept or reject fixes, write bdds
gg apply                                     # generate src until the tests pass, then build
gg test                                      # run unit tests, bdds and evals yourself
```

From then on the loop is: edit a spec, `gg apply`.

### Writing specs

`specs/specs.md` holds the project wide requirements, such as the tech stack and coding rules. Each feature gets its own directory and file, `specs/<name>/<name>.md`, created by `gg scaffold feature <name>`:

```markdown
# hello-world

brief summary of what hello-world does

## 1. requirements
- 1.1 <does something>

## 2. evals
- 2.1 checks that x happens

## 3. options
- 3.1 something optional
```

- **requirements** say what the feature does.
- **evals** say how to check it end to end.
- **options** list its flags.

An item is identified by its file, the headings and parent items it sits under, and its number, for example `specs/hello-world/hello-world.md:1.1` under `hello-world > 1. requirements`. Items can be nested (`1.2.1`), and numbering may restart under each heading: two items of the same number under different headings are different items. A spec can point at a template file next to it, such as `./output.tpl`, to pin down exact output.

### Commands

| Command | What it does |
| --- | --- |
| `gg init` | Initialises a project: creates `specs/specs.md`, scaffolds `specs/board/board.md`, a working example of a feature spec: the simplest possible trello board, when it creates the specs directory, creates the config `.gg.yaml`, and creates `CLAUDE.md`, which tells other agents that `./specs` is the source of truth and not to modify the code. In a project that already has some of these, it creates only the missing ones. Refuses to run outside a git repository. |
| `gg scaffold feature <name>` | Creates `specs/<name>/<name>.md` from the feature template. Use `/` in the name for parent directories. |
| `gg plan` | Checks the spec items that drifted from the lockfile, again until only the items whose fix was rejected drift, then writes a bdd for each spec no bdd covers, and, in the bdds that exist, updates the scenarios of the modified items that passed and adds scenarios for the added ones. Writes a prompt to `tests/evals/evals.json` for each eval item that has none. |
| `gg apply` | Runs `gg plan --fix` if specs were added or modified, then generates `src`, removes the code of removed items, runs the tests of the specs with planned or removed items until they pass and builds the app. On success it marks every planned item applied and drops the removed items from the lockfile. Stops without generating when plan fails, unless `--force` is given. Run interactively (stdin and stdout are a tty), it ends by printing `press any key to continue` to stderr and waiting for a key, ctrl+c included, then exits with its exit code; otherwise it exits without waiting. |
| `gg generate` | Runs only the generate step of `gg apply`. |
| `gg test` | Runs the unit tests, bdds and evals, streaming progress, with what failed shown under each suite, feature and eval as it ends: each failed unit test with its error message, each failed scenario with its failed step and error message, each failed eval with why, then prints a results table, what failed, with why each failed eval did, and a summary. It runs each item of the specs' evals sections, in parallel, as a prompt to a pi sdk agent in the project, with `GG_EVAL` set, and has gg's agent grade each run. Deletes the temporary files the tests create once they complete, even read-only ones. |
| `gg state ls` | Lists the added, modified, planned and removed spec items, then a summary. |
| `gg state add <spec-file> <spec-number>` | Records an item in the lockfile as it is now, as planned, changing only that item. |
| `gg state rm <spec-file> <spec-number>` | Removes an item from the lockfile, changing only that item. |
| `gg auth` | Signs in to an Anthropic subscription plan and stores the credentials for gg's agent. |
| `gg skills install` | Installs gg's own skill so other agents can use the CLI. |
| `gg --version` | Prints gg's version, as its `package.json` holds it. |

Flags:

| Command | Flag | Effect |
| --- | --- | --- |
| `gg plan` | `--fix` | Suggests fixes and prompts for each: `y` accepts it, `n` rejects it, `a` accepts it and every fix after it. Accepted fixes are applied to the spec. |
| `gg plan` | `--verbose` | Logs everything the agent says, does and thinks. |
| `gg apply` | `--force` | Generates even if plan fails or plan changes are outstanding. |
| `gg apply` | `--verbose` | Logs everything the agent does and thinks. |
| `gg apply` | `--full-regression-suite` | Runs all the tests, not only those of the changed specs. Takes a long time. |
| `gg generate` | `--force` | Generates even if specs were added or modified since they passed plan. |
| `gg generate` | `--verbose` | Logs everything the agent does and thinks. |
| `gg test` | `--bdd`, `--evals` | Runs only the bdds, or only the evals. |
| `gg test` | `--unit` | Runs only the unit tests. |
| `gg test` | `--spec <test>` | Runs only a single test: the eval of that id, or the bdd scenario tagged with it, e.g. `gg test --spec cli-test-test-2.1`. With `--bdd` or `--evals`, only in that suite. A name that is no eval or bdd tag of the project is refused. |
| `gg state ls` | `--all` | Also lists the applied items, after the others. |
| `gg state add` | `--applied` | Marks the item applied instead of planned. |
| `gg state add`, `gg state rm` | `--path <path>` | Says which item it is when its file repeats its number: the headings and parent items it sits under, joined with `>`, e.g. `'tech stack > 1.2'`. Without it, a repeated number is refused. |

Every command accepts `--help`.

Every command except `gg init` and `--help` refuses to run, and exits non-zero, unless a `.gg.yaml` is found in the current directory or one of its parents: run `gg init` to start a project.

`gg plan` checks each drifted item for contradictions and overlaps with the other specs and with gg's inbuilt specs, the conventions gg generates every project by (bdd layout, test and build commands, coding guidelines), for misnumbering, for wording that can be simplified, and for feature files that do not follow the template. The plan skill lists the drifted items with the gg that runs it, which gg names in `GG_BIN`, and identifies an item whose number its file repeats by its path, so a fix is applied only to that item. A fix may replace one item with several, one per line, e.g. splitting an item that holds two behaviours, which plan flags as one eval cannot show both: plan shows each line of it, one under the other, and the items it adds are locked with the others once plan passes them. A rejected fix leaves its item drifted for you to edit by hand: plan then ends by naming each rejected item and exits non-zero, as it does whenever `gg state ls` still lists added or modified items. Whether it passes or fails, plan ends its output with the output of `gg state ls`:

```
Lint: 1 changed, 1 rejected, 12 previously passing (ignored).

Plan failed. Edit the rejected specs, then run gg plan again:
  - specs/hello-world/hello-world.md 2.3

$ gg state ls

specs/hello-world/hello-world.md:2.3  added

0 modified, 1 added, 0 planned, 0 removed, 13 applied
```

Plan leaves in the lockfile, as removed, each item whose spec no longer exists, such as an item deleted by hand, one whose deletion you accepted or one of a deleted spec file: `gg apply` removes its code, then removes it from the lockfile.

`gg plan`, `gg apply` and `gg generate` also install the latest gg skill, the one of the gg that runs, into the project as a local agent skill under `.agents/skills/gg`, replacing an older one, so the project's agents can use gg.

`gg test` runs the suites with the test runners compiled into the gg binary, so a project using gg needs no bun, cucumber or other test runner of its own: the unit tests run with bun's runtime, as `bun test` does, and the bdds through cucumber's programmatic api (`@cucumber/cucumber/api`), as the project's `cucumber.json` configures them. A project's step definitions import `@cucumber/cucumber` and its unit tests import `bun:test` without installing either, and the results are the same as when it had them installed.

`gg test` runs the evals from the specs, never through an eval harness of the project's own: each item of every spec file's evals section is an eval, named by its spec and number as bdd tags name items, e.g. `cli-test-test-2.1`. Each runs, in parallel with the others, at most as many at once as `parallel` in `.gg.yaml` allows, as a prompt to an agent of the pi sdk in the project, with the model gg is configured with: the prompt the project's evals data gives for the item, or else the item's text. The commands the agent runs are given the variable `GG_EVAL=1`, and a project answers from its stubs when `GG_EVAL` is set: gg itself then thinks with a stubbed model served on the machine, never the real one. An eval that used more tokens than the configured limit, `eval_tokens` in `.gg.yaml`, 5000 when it sets none, fails, saying how many it used. gg's agent grades every other run: it is given the eval item, the prompt and everything the run did, every call, result and reply, in full, checks the run against the item, not the prompt, and ends its reply with `passed` or `failed: <why>`. An eval passes only when it is graded as passed. No setup is needed beyond the spec's eval items. Progress lines show the evals in the order of the specs, each with how long it took and the tokens it used, e.g. `cli-test-test-2.1 <eval description> passed (3.2s, 1200 tokens)`. Each failed eval is listed by its name with its own reason, even when another eval, of another spec file, has the same number. With `--spec <id>`, only the eval of that id runs. The eval agent's commands run with the variables `gg test` gives its suites, and against the gg built from the project, never one a `GG_BIN` inherited names.

```
  # evals
  - cli-test-test-2.1 runs `gg test` and verifies its output matches `./output.tpl`
    why: the output has no summary line
```

The evals data is the project's `tests/evals/evals.json`, and no other `evals.json`: each eval in it that names, in `spec`, the eval item it is for gives that item its `prompt`:

```json
{
  "evals": [{ "id": 1, "spec": "lint-lint-2.1", "prompt": "lint specs/lint/lint.md and report its typos" }]
}
```

`gg plan` writes a prompt to `tests/evals/evals.json` for each eval item that has none, named as bdd tags name items, e.g. `In this project, show that it <item text>. Run what you need to, then reply with what you found.`, keeping every prompt the file already gives, so you can edit them.

gg's own evals data, `tests/evals/evals.json`, has the eval agent run `bun src/test/evals.ts <id>`, e.g. `bun src/test/evals.ts cli-test-test-2.1`, which runs the eval of that item against the gg `make build` built, with a stubbed model, and says whether it passed and, if not, why. gg's `.gg.yaml` raises `eval_tokens` to 50000, as its evals build and run gg.

Once the specs pass plan, `gg plan` has the bdd agent bring the bdds in step with them: it writes a bdd for each spec that has none, rewrites the scenarios tagged with each modified item that passed, and adds scenarios for each added item that passed and no scenario is tagged with yet. It leaves the scenarios of a rejected item as they are.

`gg apply` and `gg generate` refuse to run while any spec is missing a bdd. The generate agent may write anywhere in the project, including `README.md`, except `specs/`. A skill the project ships has evals, in its `evals/evals.json`, only for the eval items of its spec, each naming its item in `spec`; a skill whose spec has no eval items needs none. The project's unit tests, bdds and evals run only through `gg test`.

To keep an apply fast, the generate agent runs only the tests of the spec files with planned or removed items, or, when none have any, those git shows changed since the last commit. `gg apply --full-regression-suite` has it run every test instead.

The generated src and unit tests reference each spec item they implement in a comment, by the id its bdd tags it with, e.g. `// spec: cli-plan-plan-1.21`. For each removed item, the generate agent removes the src, unit tests and bdd scenarios that reference only it. Once it has succeeded, `gg apply` fails if src still references a removed item, or references an item that is neither in the specs nor removed in the lockfile; otherwise it removes each removed item from the lockfile, as `gg state rm` does, and marks each planned item applied, as `gg state add --applied` does. On failure the items are left planned.

Evals and bdds run against stubbed endpoints, never real ones. A test whose result depends on how the real endpoint would behave, such as what a model generates or how herdr shows a status, is marked where it is defined: a bdd scenario with the tag `@stubbed`, an eval item by ending its text with ` # stubbed`. After the results, `gg test` warns that the marked tests that ran may not be representative, and lists them:

```
Warning: stubbed, may not be representative of the real endpoint.

  # bdd
  - tests/bdd/features/gg/plan.feature: plans a spec

  # evals
  - cli-test-test-1.1 verifies the table
```

While it generates, `gg apply` shows one progress line per message of the agent, then the summary. Every 5 minutes it asks the agent for a progress overview, which it shows between the progress lines:

```
⏺ Unit tests pass, so the generated src and bdds match the specs.

==============================
progress update
==============================
>> making good progress, code is built 5/185 evals are passing, eta around 17 minutes.

⏺ All 42 scenarios pass.

Generate: success. 1 specs generated, 3 files changed, 42 scenarios passed, 0 failed, 2 iterations.
```

When generating fails, it shows each blocker after the progress lines, then the failure summary, and exits non-zero:

```
⏺ The same failure survived three attempts, so I'm stopping.

  # conflict
  specs/plan/plan.md:14      1.9  locks every item that passes plan, including unchanged ones
  specs/state/ls/ls.md:9     1.3  lists an item as added until `gg state add` is run for it
  why: 1.9 locks items without `gg state add`, so 1.3 can never list them as added.
  failing: tests/bdd/features/state/ls/ls.feature: gg state ls lists added items

Generate: failure. 1 specs generated, 3 files changed, 41 scenarios passed, 2 failed, 3 iterations.
```

### Spec state

`specs.lock` lists every spec item that has passed plan, by its file (`specFile`), the headings and parent items it sits under (`specPath`) and its number (`specNumber`), with a hash of its text as it passed plan (`specHash`) and, once a successful `gg apply` implemented it, a hash of its text as it was implemented (`appliedHash`). Commit it.

```
$ gg state ls

specs/hello-world/hello-world.md:1.3  added
specs/hello-world/hello-world.md:2.1  modified
specs/hello-world/hello-world.md:2.2  planned
specs/hello-world/hello-world.md:2.3  removed

1 modified, 1 added, 1 planned, 1 removed, 10 applied
```

- **added**: the item is in a spec but not in the lockfile.
- **modified**: the item's text no longer matches its hash.
- **planned**: the item passed plan, and is not yet implemented in code.
- **applied**: a successful `gg apply` implemented the item in code. `gg state ls` lists applied items only with `--all`.
- **removed**: the item is in the lockfile but gone from the specs, and its code is not yet removed.

An applied item that is edited becomes modified, and planned once it passes plan again.

`gg plan --fix` updates the lockfile for you. An accepted fix can make other items drift, such as one it adds, so plan checks the drifted items again, round after round, until `gg state ls` lists none but the items whose fix you rejected. `gg state add` and `gg state rm` are there for doing it by hand, and none of the `gg state` commands use a model. A lockfile written before items had a `specPath` still works: each of its entries stands for the items of its file and number, and gets their path the next time the lockfile is written.

### Configuration

`.gg.yaml`, at the project root, is the project's config. `gg init` creates it with sensible defaults and comments on how to get started, and it is kept minimal: it sets only the model, and shows the optional keys as comments.

```yaml
# The model gg's agent thinks with, as <provider>/<id>. GG_MODEL, when set, wins over it.
model: anthropic/claude-opus-5-5

# Optional, uncomment to set:
# How hard the agent thinks: off, minimal, low, medium, high, xhigh, max. Without it, pi's default.
# thinking: medium
# The inference provider gg auth signs in to. Only anthropic (oauth) is supported.
# provider: anthropic
# The most tokens each eval gg test runs may use. Without it, 5000.
# eval_tokens: 5000
# The most tests gg test runs in parallel at once. Without it, as many as the machine runs in parallel, at least 2.
# parallel: 4
```

| Key | Purpose |
| --- | --- |
| `model` | The model gg's agent thinks with, as `<provider>/<id>`. |
| `thinking` | How hard gg's agent thinks: `off`, `minimal`, `low`, `medium`, `high`, `xhigh` or `max`. Without it, pi's default. |
| `provider` | The inference provider `gg auth` signs in to. Only `anthropic`, through oauth, is supported; any other is refused. |
| `eval_tokens` | The most tokens each eval `gg test` runs may use, a whole number above zero. Without it, 5000. An eval that uses more fails, saying how many it used. |
| `parallel` | The most tests `gg test` runs in parallel at once, a whole number above zero. Without it, as many as the machine runs in parallel, at least 2. |

A `.gg.yaml` gg cannot read, or that sets a value gg does not support, makes `gg plan`, `gg apply`, `gg generate` and `gg auth` refuse to run.

gg reads the nearest `.gg.yaml`, in the current directory or one of its parents. Commit it.

gg is also configured through environment variables, which win over `.gg.yaml`:

| Variable | Purpose |
| --- | --- |
| `GG_MODEL` | The model gg's agent uses, as `<provider>/<id>`. Overrides `model` in `.gg.yaml`. |
| `PI_CODING_AGENT_DIR` | Directory holding the agent's settings, models and credentials. |
| `GG_PROGRESS_INTERVAL` | How often, in seconds, `gg apply` and `gg generate` ask the agent for a progress overview. Defaults to 300, every 5 minutes. |
| `GG_BIN` | Set by `gg plan` to the running gg binary, which the plan skill lists the drifted specs with. |
| `GG_EVAL` | Set by `gg test` on the commands of each eval it runs. When it is set, gg answers from its stubs: its agent thinks with a stubbed model served on the machine, never the real one. |
| `GG_CUCUMBER` | Set by `gg test` on the gg it starts to run the bdds, which then runs as the compiled-in cucumber. Internal: not for setting by hand. |
| `HERDR_ENV`, `HERDR_PANE_ID`, `HERDR_BIN_PATH` | Set by herdr in its panes: gg reports its status with herdr's cli. |
| `HC_TERMINAL_ID` | Set by herdr-app in its terminals: gg reports its status there with OSC 7501. |

When gg runs in herdr, `gg plan`, `gg apply` and `gg generate` report working when they start and done when they exit, so gg appears with its status in herdr's agent pane:

- in a herdr pane (`HERDR_ENV=1`), through `$HERDR_BIN_PATH pane report-agent`, with the `HERDR_PANE_ID` herdr sets;
- in a herdr-app terminal (`HC_TERMINAL_ID` is set), as an OSC 7501 report with app `gg`, written to the tty, never to stdout or stderr, so `hc get` shows its status.

Outside herdr nothing is reported.

While `gg plan` or `gg apply` waits for you to accept or reject a fix, it reports that it needs input, which herdr and herdr-app show as `blocked`, then working again once you have answered.

## Maintainers

[@jamesla](https://github.com/jamesla)

## Contributing

Questions and bug reports are welcome as [GitHub issues](https://github.com/jamesla/gg/issues). Pull requests are accepted.

gg is built with gg, so a change starts in `specs/`, not in `src/`:

1. Edit or add the spec items under `specs/`.
2. Run `gg plan --fix`, then `gg apply`.
3. Run `gg test` and commit the specs, `specs.lock` and the generated changes together.

Pull requests that edit `src/` or `tests/` without a matching spec change will be asked to move the change into a spec.

Releases are cut with the project's `release` agent skill, in `src/release/skill`: each run bumps the version, following semantic versioning, with `bun pm version`, commits the changes and the bump in one atomic commit, and creates a GitHub tag and release whose tag matches the version in `package.json`. It runs bun through `nix develop -c` when bun is not on the PATH, and stops before committing when the version bump fails or leaves the version empty.

For local development, `nix develop` gives you a shell with the toolchain and `nix build` puts the binary at `result/bin/gg`.

## License

[MIT](LICENSE) © @jamesla
