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
| `terraform state rm` | `gg state add`, `gg state rm` | Edits the state by hand: `gg state add` has the model check the item first. |

Because only drifted items are checked and regenerated, a one line spec change costs a small plan and a small apply, not a rebuild of the whole project.

### Regression free by construction

The real problem with agent written code is not the first version, it is the tenth change. Ask an agent for a new feature and it will quietly break an old one, because nothing it can see tells it what the old one was supposed to do. Prompting an agent directly gives you no protection against this, and most spec driven frameworks do not either: they turn a spec into code, but nothing holds the code to every earlier spec afterwards.

gg is built so that a change cannot land unless everything specified before it still works.

gg never goes straight from a spec to code. Every change passes through the same pipeline:

```
spec -> bdd -> src -> bdd / evals / unit tests
```

1. **spec -> bdd.** Before any code is written, each spec item becomes Gherkin scenarios that link back to it by number. The scenarios cover what the item says should happen and the inverse cases: bad input, missing files, the flag left off, the command that should be refused.
2. **bdd -> src.** The agent generates `src` against those scenarios. It cannot write to `specs/`, which gg makes read-only while the agent works, nor to `specs.lock`, which gg restores afterwards, so it cannot change the requirements to suit its code.
3. **src -> tests.** The agent then runs all three suites and keeps fixing `src` until they pass: the bdds test each feature functionally from the outside, the evals run the built app end to end as each spec's `evals` section describes, and the unit tests cover the code itself.

That gives three properties which together are what make it regression free:

- **Every behaviour has a test that came first.** Each spec item has scenarios, including its failure cases, written before the code that satisfies them.
- **Every apply reruns the tests.** An apply runs every test of the specs it changes, and `gg apply --full-regression-suite` or `gg test` runs every test of every spec, so a regression fails before it lands.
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

gg plan                                      # check the new specs, lock them, write bdds and evals
gg apply                                     # generate src until the tests pass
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

An item is identified by its file, the headings and parent items it sits under, and its number, for example `specs/hello-world/hello-world.md:1.1` under `hello-world > 1. requirements`. Items can be nested (`1.2.1`) and are numbered in order under their section or parent item: `gg plan` refuses a misnumbered item, such as a number used twice, skipped or of another section. Two items of the same number under different headings, as a file with no sections may have, are different items. A spec can point at a template file next to it, such as `./output.tpl`, to pin down exact output.

### Commands

| Command | What it does |
| --- | --- |
| `gg init` | Initialises a project in a git repository: creates `.gg.yaml`, `specs/specs.md`, `CLAUDE.md` (telling other agents that `./specs` is the source of truth), and, when `specs/` has no feature yet, scaffolds `specs/board/board.md`, the simplest possible trello board, as a working example. Creates only the parts that are missing. Refuses to run outside a git repository. |
| `gg scaffold feature <name>` | Creates `specs/<name>/<name>.md` from the feature template. |
| `gg plan` | Checks every spec file's format and numbering, adds each added or modified item to the lockfile as `gg state add` does (halting at the first rejection), lists removed items, then has an agent write the bdds, evals and step definitions of the planned items. |
| `gg apply` | Refuses to start while items are added or modified (run `gg plan` first). Removes the bdds and evals of removed items, has an agent write the tests planned items lack and rewrite those contradicting them, then generate `src`. When the agent reports success, runs `gg test` on the specs with planned or removed items and has the agent rework `src` until they pass, at most 3 times; a bdd or step definition that no implementation could pass is rewritten without weakening what it asserts, then rerun. On success marks every planned item applied and removes the removed items from the lockfile. Waits for a keypress before exiting. |
| `gg test` | Runs the unit tests, bdds and evals in parallel and reports them. |
| `gg state ls` | Lists the added, modified, planned and removed items, grouped by state, then a summary. |
| `gg state add <spec-file> <number>` | Checks an item, then adds it to the lockfile as planned. |
| `gg state rm <spec-file> <number>` | Removes an item from the lockfile. |
| `gg auth` | Signs in to an Anthropic subscription plan with oauth. |
| `gg skills install` | Installs gg's own agent skill so other agents can use the CLI. |
| `gg --version` | Prints gg's version from its `package.json`. |

| Command | Flag | Effect |
| --- | --- | --- |
| `gg plan` | `--verbose` | Also logs the agent's messages, tool calls and tool output. |
| `gg apply` | `--force` | Starts despite added or modified specs. |
| `gg apply` | `--verbose` | Also logs the agent's tool calls and tool output. |
| `gg apply` | `--full-regression-suite` | Runs every test, not only those of the specs with planned or removed items. |
| `gg test` | `--unit`, `--bdd`, `--evals` | Runs only that suite; they combine, e.g. `--unit --bdd`. |
| `gg test` | `--spec <id>` | Runs only the tests of one spec item, e.g. `--spec cli-test-test-2.1`. |
| `gg state ls` | `--all` | Also lists applied items. |
| `gg state add` | `--applied` | Marks the item applied instead of planned. |
| `gg state add`, `gg state rm` | `--path <path>` | Names the headings and parent items the item sits under, joined with `>`, e.g. `'plan > 1. requirements > 1.9'`: needed when the number repeats. |

Every command accepts `--help`. Every command except `gg init` and help refuses to run unless a `.gg.yaml` is found in the current directory or one of its parents; gg then runs from that directory.

#### gg plan

A spec file passes the format check when it starts with a `# ` title, has at least one `## <n>. <name>` heading, and every list item under a heading is numbered. Headings are numbered 1, 2, 3…, and the items under a heading or parent item `<p>` are numbered `<p>.1`, `<p>.2`… A file that fails either check is counted as rejected, its reason goes to stderr, and nothing is added.

Each drifted item is then checked as `gg state add` checks it, streaming a line as each finishes:

```
>> updating specs
   [+] specs/cli/plan/plan.md 1.9 <planned>
   [~] specs/cli/state/ls/ls.md 1.2 <planned>
   [-] specs/cli/test/test.md 1.4 <removed>
<< 1 added, 1 modified, 1 removed, 0 rejected, 120 unchanged

>> plan: success
```

Before the summary, plan quietly has its agent write the bdds, evals and step definitions of the planned items. On the first rejection plan writes the reason and suggestion to stderr as `gg:` lines, counts the items left as unchanged, ends with `>> plan: error` and exits non-zero; an agent error ends the same way. The agent may not write to `specs/` (made read-only while it works) or `specs.lock` (restored after it works).

#### gg state add

Section headings are added without a check. Any other item is rejected, with a reason and a suggestion, when it is misnumbered, or when the model, given the item and every spec file, replies `failed: <reason>` (with an optional `suggestion: <change>` line): because it contradicts or overlaps an existing item, is not worded in as few words as possible, or holds more than one requirement. An item the lockfile already holds with the same text is not checked again.

#### gg apply

gg apply shows the agent's messages as `⏺` lines and, every 5 minutes, a progress update:

```
⏺ specs/gg/lint.md 1.7 is new and has no scenario yet, so I'll add one.

==============================
progress update
==============================
>> generating src, 5 minutes in, 14 messages so far, 40 of 42 tests passing.

⏺ gg test: 42 tests passed, 0 failed.

Generate: success. 1 specs generated, 3 files changed, 42 scenarios passed, 0 failed, 1 iterations.
```

On failure it prints `Generate: failure. …`, then the blockers the agent reported (`# conflict`, `# unsatisfiable` or `# blocker` messages) as a numbered list of the specs that need you, ending `Then run `gg plan` and `gg apply`.`, and exits non-zero. `specs/` is read-only and `specs.lock` restored while the agent works, so it cannot change the requirements.

The agent is held to these standards unless a spec says otherwise: 100% unit test coverage; twelve-factor src; no scripts unless requested; code in `./src` and tests in `./tests`; a README good enough to open source; no options beyond a feature's options section; evals within the token limit; skills with progressive disclosure; evals and bdds against stubbed endpoints; `spec: <id>` comments; tests run only through `gg test`.

#### gg test

```
⏺ unit   running
⏺ bdd    running 3 features
⏺ evals  running 2 evals
⏺ unit   passed  12 passed, 0 failed (1.3s)
⏺ bdd    tests/bdd/features/demo/demo.feature passed (2.1s)
⏺ bdd    passed  5 passed, 0 failed (4.0s)
⏺ evals  demo-demo-2.1 Show that demo says hello when asked. passed (8.2s, 1830 tokens)
⏺ evals  passed  2 passed, 0 failed (9.1s)

suite  result  passed  failed
unit   passed  12      0
bdd    passed  5       0
evals  passed  2       0

Test: success. 3 of 3 suites passed, 19 tests passed, 0 failed.
```

- **unit**: every `*.test.*` and `*.spec.*` file outside `node_modules` and dot directories, run with the bun compiled into gg (`bun test`), so the project needs no bun of its own.
- **bdd**: every scenario of `tests/bdd/features/**/*.feature`, each in its own process, with the cucumber compiled into gg. Step definitions are loaded from `tests/bdd/main.ts`, else every script under `tests/bdd`, and import `@cucumber/cucumber` without installing it.
- **evals**: each entry of `tests/evals/evals.json`, `{"evals": [{"id": 1, "spec": "<item id>", "prompt": "<what to show>"}]}`, carried out by an agent in the project, then graded by the model (`passed` or `failed: <why>`). An eval that uses more tokens than `eval_tokens` fails.

Tests run at most `parallel` at a time. Failures are listed after the table. A scenario tagged `@stubbed`, or an eval whose prompt ends with ` # stubbed`, ran against a stubbed endpoint and is listed under `Warning: stubbed, may not be representative of the real endpoint.`

### Spec state

`specs.lock` lists every item that has passed plan, matching `specs/cli/state/schema.json.tpl`: its file (`specFile`), the headings and parent items it sits under (`specPath`), its number (`specNumber`), the sha256 of its line (`specHash`) and, once applied, the hash of its line as implemented (`appliedHash`). Commit it.

```
$ gg state ls --all

ADDED (1)
SPEC                         ITEM   TEXT
specs/gg/lint/lint.md        1.7    fails if any spec is misnumbered

REMOVED (1)
SPEC                         ITEM   TEXT
specs/gg/test/test.md        1.4    -

APPLIED (2)
SPEC                         ITEM   TEXT
specs/gg/lint/lint.md        1.1    checks every spec file
specs/gg/state/state.md      1.1    maintains a lockfile

0 modified, 1 added, 0 planned, 1 removed, 2 applied
```

- **added**: in a spec, not in the lockfile.
- **modified**: its line no longer matches its hash.
- **planned**: passed plan, not yet implemented.
- **applied**: implemented by a successful `gg apply`; listed only with `--all`.
- **removed**: in the lockfile but gone from the specs.

Text is cut to 60 characters with `…`.

### Configuration

`.gg.yaml`, at the project root, configures gg. `gg init` writes it with every option commented out under a line describing it:

| Key | Purpose | Default |
| --- | --- | --- |
| `model` | The model, as `<provider>/<id>` | `anthropic/claude-opus-4-7` |
| `thinking` | `off`, `minimal`, `low`, `medium`, `high`, `xhigh` or `max` | `low` |
| `provider` | The inference provider `gg auth` signs in to; only `anthropic` (oauth) | `anthropic` |
| `parallel` | The most tests `gg test` runs at once | `4` |
| `eval_tokens` | The most tokens one eval may use | `5000` |
| `iterations` | The most iterations `gg apply` reworks failing tests | `3` |

Each option can be overridden with an environment variable, `GG_<OPTION>` (e.g. `GG_MODEL`, `GG_EVAL_TOKENS`). Other variables:

| Variable | Purpose |
| --- | --- |
| `PI_CODING_AGENT_DIR` | The pi agent directory holding credentials (`auth.json`, written `0600` by `gg auth`) and model overrides (`models.json`), `~/.pi/agent` by default. |
| `ANTHROPIC_API_KEY` | An API key, used instead of `gg auth`'s oauth credentials. |
| `GG_ANTHROPIC_TOKEN_URL` | The oauth token endpoint `gg auth` uses, e.g. a stub's. |
| `GG_PROGRESS_INTERVAL` | Seconds between `gg apply`'s progress updates, 300 by default. |
| `GG_BDD_WORKER` | Internal: set by `gg test` on the gg process it starts to run one scenario. |
| `HERDR_ENV`, `HERDR_PANE_ID`, `HERDR_BIN_PATH` | Set by herdr: `gg plan` and `gg apply` report `working`, then `idle`, with `herdr pane report-agent`. |

## Maintainers

[@jamesla](https://github.com/jamesla)

## Contributing

Questions and bug reports are welcome as [GitHub issues](https://github.com/jamesla/gg/issues). Pull requests are accepted.

gg is built with gg, so a change starts in `specs/`, not in `src/`:

1. Edit or add the spec items under `specs/`.
2. Run `gg plan`, then `gg apply`.
3. Run `gg test` and commit the specs, `specs.lock` and the generated changes together.

Pull requests that edit `src/` or `tests/` without a matching spec change will be asked to move the change into a spec.

Releases are cut with the project's `release` agent skill, in `src/release/skill` (linked from `.claude/skills/release`): each run bumps the version, following semantic versioning, with `bun pm version`, commits the changes and the bump in one atomic commit, and creates a GitHub tag and release whose tag matches the version in `package.json`. It runs bun through `nix develop -c` when bun is not on the PATH, and stops before committing when the version bump fails or leaves the version empty.

For local development, `nix develop` gives you a shell with the toolchain and `nix build` puts the binary at `result/bin/gg`.

## License

[MIT](LICENSE) © @jamesla
