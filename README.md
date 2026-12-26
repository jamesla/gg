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

gg makes the specs the source of truth and enforces it:

- **Numbered spec items.** Every requirement has a number, so a bdd scenario, a lockfile entry and a review comment can all point at exactly one line.
- **A lockfile.** `specs.lock` records a hash of each item that has been checked, so gg knows what was added or modified since.
- **Plan, then apply.** `gg plan` checks the drifted items and proposes fixes you accept or reject. `gg apply` generates the code.
- **Hooks.** The agent is blocked from writing to `specs/`, so it cannot change the requirements to make its code pass.
- **Tests as proof.** Generation is not finished until the bdds, evals and unit tests pass.

gg is inspired by [Terraform](https://developer.hashicorp.com/terraform), for the plan, apply and state workflow, and by [Rails](https://rubyonrails.org), for scaffolding and convention over configuration.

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

gg auth                          # sign in to your model provider, once
gg init                          # creates specs/specs.md
gg scaffold feature hello-world  # creates specs/hello-world.md
$EDITOR specs/hello-world.md     # write the requirements

gg plan --fix                    # check the new specs, accept or reject fixes, write bdds
gg apply                         # generate src until the tests pass, then build
gg test                          # run unit tests, bdds and evals yourself
```

From then on the loop is: edit a spec, `gg apply`.

### Writing specs

`specs/specs.md` holds the project wide requirements, such as the tech stack and coding rules. Each feature gets its own file, created by `gg scaffold feature <name>`:

```markdown
# hello-world

brief summary of what hello-world does

## 1. requirements
- 1.1 <does something>
- 1.2 <does something else>

## 2. evals
- 2.1 checks that x happens
- 2.2 checks that y happens

## 3. options
- 3.1 optional flag --force
```

- **requirements** say what the feature does.
- **evals** say how to check it end to end.
- **options** list its flags.

An item is identified by its file and number, for example `specs/hello-world.md:1.2`. Items can be nested (`1.2.1`). A spec can point at a template file next to it, such as `./output.tpl`, to pin down exact output.

### Commands

| Command | What it does |
| --- | --- |
| `gg init` | Initialises a project: creates `specs/specs.md`. |
| `gg scaffold feature <name>` | Creates `specs/<name>.md` from the feature template. Use `/` in the name for directories. |
| `gg plan` | Checks the spec items that drifted from the lockfile, then writes a bdd for each spec no bdd covers. |
| `gg apply` | Runs `gg plan --fix` if specs were added or modified, then generates `src`, runs the tests until they pass and builds the app. |
| `gg generate` | Runs only the generate step of `gg apply`. |
| `gg test` | Runs the unit tests, bdds and evals, streaming progress, then prints a results table and a summary. |
| `gg state ls` | Lists the added and modified spec items, then a summary. |
| `gg state add <spec-file> <spec-number>` | Records an item in the lockfile as it is now. |
| `gg state rm <spec-file> <spec-number>` | Removes an item from the lockfile. |
| `gg auth` | Signs in to an Anthropic subscription plan and stores the credentials for gg's agent. |
| `gg skills install` | Installs gg's own skill so other agents can use the CLI. |

Flags:

| Command | Flag | Effect |
| --- | --- | --- |
| `gg plan` | `--fix` | Suggests fixes and prompts `y`/`n` for each. Accepted fixes are applied to the spec. |
| `gg plan` | `--verbose` | Logs everything the agent says, does and thinks. |
| `gg apply` | `--force` | Generates even if plan changes are outstanding. |
| `gg apply` | `--verbose` | Logs everything the agent does and thinks. |
| `gg generate` | `--force` | Generates even if specs were added or modified since they passed plan. |
| `gg generate` | `--verbose` | Logs everything the agent does and thinks. |
| `gg test` | `--unit`, `--bdd`, `--evals` | Runs only that suite. |
| `gg state ls` | `--all` | Also lists unchanged items. |

Every command accepts `--help`.

`gg plan` checks each drifted item for contradictions and overlaps with the other specs, for wording that can be simplified, and for feature files that do not follow the template. `gg apply` and `gg generate` refuse to run while any spec is missing a bdd.

### Spec state

`specs.lock` lists every spec item that has passed plan, with a hash of its text. Commit it.

```
$ gg state ls

specs/hello-world.md:1.3  added
specs/hello-world.md:2.1  modified

1 modified, 1 added, 12 unchanged
```

- **added**: the item is in a spec but not in the lockfile.
- **modified**: the item's text no longer matches its hash.
- **unchanged**: the item matches the lockfile and is not checked again.

`gg plan --fix` updates the lockfile for you. `gg state add` and `gg state rm` are there for doing it by hand, and none of the `gg state` commands use a model.

### Configuration

gg is configured through environment variables:

| Variable | Purpose |
| --- | --- |
| `GG_MODEL` | The model gg's agent uses, as `<provider>/<id>`. |
| `PI_CODING_AGENT_DIR` | Directory holding the agent's settings, models and credentials. |

## Maintainers

[@jamesla](https://github.com/jamesla)

## Contributing

Questions and bug reports are welcome as [GitHub issues](https://github.com/jamesla/gg/issues). Pull requests are accepted.

gg is built with gg, so a change starts in `specs/`, not in `src/`:

1. Edit or add the spec items under `specs/`.
2. Run `gg plan --fix`, then `gg apply`.
3. Run `gg test` and commit the specs, `specs.lock` and the generated changes together.

Pull requests that edit `src/` or `tests/` without a matching spec change will be asked to move the change into a spec.

For local development, `nix develop` gives you a shell with the toolchain and `nix build` puts the binary at `result/bin/gg`.

## License

[MIT](LICENSE) © @jamesla
