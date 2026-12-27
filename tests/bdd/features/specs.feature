Feature: specs

  @specs-1.1
  Scenario: gg is written in typescript
    Then the project's nix build is of the typescript package "gg"
    And every file of the project's src, besides its skills, is typescript

  @specs-1.2
  Scenario: gg's command line is defined with crust
    Then the project depends on the library "crustjs"
    When I run "gg"
    Then the exit code is 2
    And stderr mentions "Usage:"
    And stderr mentions "gg [options]"
    When I run "gg nope"
    Then the exit code is 2
    And stderr mentions "Error: Unknown command"

  @specs-1.3
  Scenario: the project is developed and built with a nix flake
    Then the project's nix flake has a development shell and a package
    When I ask make what "make build" would run
    Then make would run "nix build"

  @specs-1.4
  Scenario: the bdds are written in gherkin
    Then every bdd of the project is a gherkin feature

  @specs-1.5
  Scenario: gg's agent is one of the pi sdk
    Given a fake model that in turn:
      | writes | hello.txt |
      | says   | done      |
    Then the project depends on the library "@earendil-works/pi-coding-agent"
    When I run "gg generate"
    Then the exit code is 0
    And stdout is "⏺ done"
    And the model was asked as pi asks a model
    And the file "hello.txt" contains:
      """
      written by the agent
      """

  @specs-1.6
  Scenario: agents can install gg's command line as a skill with crust's skills
    When I run "gg skills install --skill gg --agent pi --scope project"
    Then the exit code is 0
    And the file ".agents/skills/gg/SKILL.md" mentions "name: gg"
    And the file ".agents/skills/gg/SKILL.md" mentions "`gg generate`"
    And the file ".agents/skills/gg/SKILL.md" mentions "`gg plan`"
    And the file ".agents/skills/gg/SKILL.md" mentions "`gg apply`"
    And the file ".agents/skills/gg/commands/generate.md" mentions "--verbose"

  @specs-1.6
  Scenario: gg lists its skill commands
    When I run "gg"
    Then the exit code is 2
    And stderr mentions "skills"

  @specs-1.7
  Scenario: the unit tests fail under 100% coverage
    Then the project's unit tests need a coverage of 100%

  @specs-1.8
  Scenario: the model gg plan's agent thinks with is configured through the environment
    Given a fake model whose plan output is:
      """
      []
      """
    When I run "gg plan" with "GG_MODEL" set to "nope/nope"
    Then the exit code is 1
    And stderr mentions "the model nope/nope is not one pi knows"
    And the model was not asked

  @specs-1.8
  Scenario: the model of the agent is configured through the environment
    Given a fake model that in turn:
      | says | done |
    When I run "gg generate" with "GG_MODEL" set to "nope/nope"
    Then the exit code is 1
    And stderr mentions "the model nope/nope is not one pi knows"
    And the model was not asked

  @specs-1.8
  Scenario: the agent's output goes to stdout and gg's own messages to stderr
    Given a fake model that in turn:
      | says | hello |
    When I run "gg generate"
    Then the exit code is 0
    And stdout is "⏺ hello"
    And stderr is empty
    When I run "gg generate" with "GG_MODEL" set to "nope/nope"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "gg: failed to generate"

  @specs-1.9
  Scenario: the project implements no scripts
    Then no file of the project is a script
    And every hook of the project's skills is run by gg

  @specs-1.10
  Scenario: all of gg's code, its skills and its eval harness included, lives in src
    Then all of the project's code lives in src
    And the project's eval harness lives in src
    And the project's nix build compiles gg from src
    And the project has a skill called "generate"
    And the project has a skill called "plan"
    And the project has a skill called "bdd"

  @specs-1.12
  Scenario: the project's skills follow the agentskills.io format
    Then every skill of the project has a name and a description in the agentskills.io format

  @specs-1.12
  Scenario: the project's skills include evals
    Then every skill of the project has evals in the agentskills.io format

  @specs-1.13
  Scenario: each eval of the project's skills fits in 5000 tokens
    Then every eval of the project's skills, with its skill and the files the skill links, is under 5000 tokens

  @specs-1.14
  Scenario: the project's skills disclose their details progressively
    Then every skill of the project keeps its instructions short and links the files that hold its details

  @specs-1.15
  Scenario: gg plans without the claude code cli
    Given a fake claude on the PATH
    And a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      """
    And a file "tests/bdd/features/a.feature" containing:
      """
      Feature: a
      """
    And a fake model whose plan output is:
      """
      []
      """
    When I run "gg plan"
    Then the exit code is 0
    And claude was not run
    And the model was asked 1 time

  @specs-1.15
  Scenario: gg generates without the claude code cli
    Given a fake claude on the PATH
    And a fake model that in turn:
      | says | done |
    When I run "gg generate"
    Then the exit code is 0
    And claude was not run
    And the model was asked 1 time

  @specs-1.15
  Scenario: neither gg nor its tasks run the claude code cli
    Then no file of the project's src runs the program "claude"
    When I ask make what "make evals" would run
    Then make would run no command that runs "claude"
    When I ask make what "make build" would run
    Then make would run no command that runs "claude"

  @specs-1.16
  Scenario: src is grouped in a folder per feature
    Then the project's src has a folder per feature:
      | apply    |
      | auth     |
      | bdd      |
      | generate |
      | init     |
      | plan     |
      | scaffold |
      | state    |
      | test     |
      | hook     |
      | agent    |
      | cli      |
      | herdr    |

  @specs-1.17
  Scenario: gg is installable as a nix package
    When I ask nix for the name of the project's default package
    Then the package is named "gg" and installs the binary "gg"

  @specs-1.18
  Scenario Outline: gg <command> appears in herdr's agent pane, working while it runs and done once it has
    Given gg runs in a herdr terminal
    And a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      """
    And a file "tests/bdd/features/a.feature" containing:
      """
      Feature: a
      """
    And a fake model that replies in turn:
      | [] |
      | [] |
    When I run "gg <command>"
    Then the exit code is 0
    And herdr was told gg is "working", then "done"
    And stderr is empty

    Examples:
      | command          |
      | plan             |
      | apply            |
      | generate --force |

  @specs-1.18
  Scenario: gg tells herdr nothing when it does not run in herdr
    Given a fake model that in turn:
      | says | done |
    When I run "gg generate"
    Then the exit code is 0
    And stdout is "⏺ done"
    And stderr is empty
    And herdr was told nothing

  @specs-1.18
  Scenario: what gg tells herdr goes to its terminal, not to its output
    Given gg runs in a herdr terminal
    And a fake model that in turn:
      | says | done |
    When I run "gg generate"
    Then the exit code is 0
    And stdout is "⏺ done"
    And stderr is empty
    And herdr was told gg is "working", then "done"

  @specs-1.19
  Scenario: gg plan uses the model the config .gg.yaml names
    Given a file ".gg.yaml" containing:
      """
      model: nope/nope
      """
    And a fake model whose plan output is:
      """
      []
      """
    When I run "gg plan" with "GG_MODEL" set to ""
    Then the exit code is 1
    And stderr mentions "the model nope/nope is not one pi knows"
    And the model was not asked

  @specs-1.19
  Scenario: gg uses the config .gg.yaml of the project it runs in, from a directory under its root
    Given a file ".gg.yaml" containing:
      """
      model: nope/nope
      """
    And a fake model that in turn:
      | says | done |
    When I run "gg generate" in the directory "a/b" with "GG_MODEL" set to ""
    Then the exit code is 1
    And stderr mentions "the model nope/nope is not one pi knows"
    And the model was not asked

  @specs-1.19
  Scenario: gg refuses a config .gg.yaml it cannot read
    Given a file ".gg.yaml" containing:
      """
      model: [nope
      """
    And a fake model that in turn:
      | says | done |
    When I run "gg generate" with "GG_MODEL" set to ""
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "cannot read"
    And stderr mentions ".gg.yaml"
    And the model was not asked

  @specs-1.20
  Scenario Outline: gg <command> refuses to run outside a gg project
    Given a new directory outside any gg project that I navigate into
    And a fake model that in turn:
      | says | done |
    When I run "gg <command>"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "no .gg.yaml found"
    And stderr mentions "gg init"
    And the project directory is empty
    And the model was not asked

    Examples:
      | command                                              |
      | apply                                                |
      | auth                                                 |
      | generate --force                                     |
      | plan                                                 |
      | scaffold feature a                                   |
      | state ls                                             |
      | state add specs/a.md 1.1                             |
      | state rm specs/a.md 1.1                              |
      | test                                                 |
      | skills install --skill gg --agent pi --scope project |

  @specs-1.20
  Scenario: gg runs in a directory whose parent holds the .gg.yaml
    Given a new directory outside any gg project that I navigate into
    And a file ".gg.yaml" containing:
      """
      # a gg project
      """
    When I run "gg state ls" in the directory "a/b"
    Then the exit code is 0
    And stderr is empty

  @specs-1.20
  Scenario: gg init starts a gg project outside one, and gg then runs in it
    Given a new directory outside any gg project that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And stderr is empty
    When I run "gg state ls"
    Then the exit code is 0
    And stderr is empty

  @specs-1.20
  Scenario Outline: gg <command> shows help outside a gg project
    Given a new directory outside any gg project that I navigate into
    When I run "gg <command>"
    Then the exit code is 0
    And stdout mentions "Usage:"
    And stderr is empty
    And the project directory is empty

    Examples:
      | command          |
      | --help           |
      | state ls --help  |
      | generate --help  |
