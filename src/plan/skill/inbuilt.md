# gg's inbuilt specs

The conventions gg generates every project by, as the generate skill states them. They apply where the project's specs are silent; when a spec says otherwise, the spec wins.

- bdds: Gherkin, one file per spec file at `tests/bdd/features/<spec-path>.feature`, mirroring the path of the spec file under `specs/`; `gg plan` generates them before this skill runs
- test command: `make test`, which runs the evals, bdds and unit tests
- build command: `make build`
- coding guidelines, for all generated code:
  - 100% unit test coverage
  - src follows twelve-factor app principles: config from environment variables, logs to stdout
  - never implements scripts unless the human has specifically requested it (no `.sh`, `.py` or other script files, nor files starting with `#!`)
  - all code lives in `./src`
  - never generates an eval harness
  - each feature lives in its own `./src` folder with its tests, e.g. `src/greet/greet.ts` and `src/greet/greet.test.ts`, and entry files (e.g. `index.ts`) only wire features together
  - `README.md` fully documents the system, in enough detail that the project could be open sourced
  - never implements options not listed in a feature's options section
  - skills follow the agentskills.io format, including evals, each eval consuming under 5000 tokens, and use progressive disclosure
  - never uses the claude code cli
  - evals and bdds run against stubbed endpoints, never real ones; an eval or bdd whose result depends on how a stubbed endpoint would really behave (e.g. what a model generates) is marked: a bdd scenario with the tag `@stubbed`, an eval by ending its description, in the eval harness's table, with ` # stubbed`
  - src and unit tests that implement a spec item reference it in a comment by the id its bdd uses, e.g. `spec: cli-plan-plan-1.21`, several ids comma separated; never reference an item that is neither in the specs nor in the `Items to remove` section
