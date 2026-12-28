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

  @specs-1.7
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

  @specs-1.7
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

  @specs-1.8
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

  @specs-1.8
  Scenario: gg runs in a directory whose parent holds the .gg.yaml
    Given a new directory outside any gg project that I navigate into
    And a file ".gg.yaml" containing:
      """
      # a gg project
      """
    When I run "gg state ls" in the directory "a/b"
    Then the exit code is 0
    And stderr is empty

  @specs-1.8
  Scenario: gg init starts a gg project outside one, and gg then runs in it
    Given a new directory outside any gg project that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And stderr is empty
    When I run "gg state ls"
    Then the exit code is 0
    And stderr is empty

  @specs-1.8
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

  @specs-1.9
  Scenario: gg is installable as a nix package
    When I ask nix for the name of the project's default package
    Then the package is named "gg" and installs the binary "gg"

  @specs-1.10
  Scenario Outline: gg <command> installs the latest gg skill into the repo as a local agent skill
    Given a file ".gg.yaml" containing:
      """
      # a gg project
      """
    And a fake model whose plan output is:
      """
      []
      """
    When I run "gg <command>"
    Then the exit code is <code>
    And the file ".agents/skills/gg/SKILL.md" mentions "name: gg"
    And the file ".agents/skills/gg/SKILL.md" mentions "`gg plan`"
    And the file ".agents/skills/gg/commands/generate.md" mentions "--verbose"

    Examples:
      | command          | code |
      | plan             | 0    |
      | generate --force | 0    |

  @specs-1.10
  Scenario: gg replaces an older gg skill in the repo with the latest
    Given a file ".gg.yaml" containing:
      """
      # a gg project
      """
    And a file ".agents/skills/gg/SKILL.md" containing:
      """
      name: gg
      an older skill
      """
    And a file ".agents/skills/gg/commands/gone.md" containing:
      """
      a command gg no longer has
      """
    And a fake model whose plan output is:
      """
      []
      """
    When I run "gg plan"
    Then the exit code is 0
    And the file ".agents/skills/gg/SKILL.md" does not mention "an older skill"
    And the file ".agents/skills/gg/SKILL.md" mentions "`gg apply`"
    And the file ".agents/skills/gg/commands/gone.md" does not exist

  @specs-1.10
  Scenario: gg leaves the repo's skill alone when it only shows help
    Given a file ".gg.yaml" containing:
      """
      # a gg project
      """
    When I run "gg plan --help"
    Then the exit code is 0
    And the file ".agents/skills/gg/SKILL.md" does not exist
