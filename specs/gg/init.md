# init

creates a init subcommand callable via `gg init` with the purpose of initialising a new gg project

## 1. requirements
- 1.1 creates `./specs/specs.md` with the content below
- 1.2 copies this project's generate and lint skills into `./claude/skills/generate` and `./claude/skills/lint`

./specs/specs.md
```
# specs

## 1. requirements
# tech stack
- 1.1 written in rust
- 1.2 uses nix flakes for local development and build
- 1.3 bdds are written in gherkin
- 1.4 100% unit test coverage
- 1.5 src follows twelve-factor app principles
- 1.6 never implements scripts
- 1.7 skills follow the agentskills.io format, including evals
- 1.8 each eval consumes under 5000 tokens
- 1.9 skills use progressive disclosure
```
