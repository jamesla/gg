Feature: specs

  The requirements every gg command meets.

  @specs-1.6
  Scenario: gg installs its skill so agents can use the cli as a skill
    Given a gg project
    When I run "gg --help"
    Then the command succeeds
    And the output contains "skills"

  @specs-1.6
  Scenario: gg skills manages gg's agent skill installations
    Given a gg project
    When I run "gg skills --help"
    Then the command succeeds
    And the output contains "install"

  @specs-1.7
  Scenario: gg uses the config values in .gg.yaml
    Given a gg project with the spec "specs/demo/demo.md"
    And the file ".gg.yaml" containing:
      """
      model: anthropic/claude-haiku-4-5
      """
    When I run "gg state add specs/demo/demo.md 1.1"
    Then the command succeeds
    And the stub model was asked for the model "claude-haiku-4-5"

  @specs-1.8
  Scenario Outline: gg <command> refuses to run without a .gg.yaml
    Given a git repository without a .gg.yaml
    When I run "gg <command>"
    Then the command fails
    And the output contains ".gg.yaml"
    And the stub model received no request

    Examples:
      | command                              |
      | state ls                             |
      | state add specs/demo/demo.md 1.1     |
      | state rm specs/demo/demo.md 1.1      |
      | plan                                 |
      | apply                                |
      | test                                 |
      | scaffold feature hello-world         |
      | auth                                 |

  @specs-1.8
  Scenario: gg scaffold creates nothing without a .gg.yaml
    Given a git repository without a .gg.yaml
    When I run "gg scaffold feature hello-world"
    Then the command fails
    And the file "specs/hello-world/hello-world.md" does not exist

  @specs-1.8
  Scenario: gg runs in a subdirectory of a project with a .gg.yaml
    Given a gg project with the spec "specs/demo/demo.md"
    When I run "gg state ls" in the directory "src/deep"
    Then the command succeeds

  @specs-1.8
  Scenario: gg init runs without a .gg.yaml
    Given a git repository without a .gg.yaml
    When I run "gg init"
    Then the command succeeds

  @specs-1.8
  Scenario Outline: gg help runs without a .gg.yaml
    Given a git repository without a .gg.yaml
    When I run "<command>"
    Then the command succeeds
    And the output contains "plan"

    Examples:
      | command          |
      | gg --help        |
      | gg plan --help   |

  @specs-1.9 @nix
  Scenario: gg is installable as a nix package
    Then gg's flake has a default package for every system it supports

  @specs-1.1
  Scenario: gg is written in typescript
    Then gg's source is written in typescript

  @specs-1.2
  Scenario: gg uses crust as its cli library
    Then gg's package.json depends on "crustjs"
    And gg's source imports "crustjs"

  @specs-1.3 @nix
  Scenario: gg uses nix flakes for local development and build
    Then gg's flake has a default dev shell for every system it supports
    And gg's flake has a default package for every system it supports

  @specs-1.4
  Scenario: gg's bdds are written in gherkin
    Then every bdd in gg's repository is a gherkin feature file

  @specs-1.5
  Scenario: gg uses the pi sdk as its agent
    Then gg's package.json depends on "@earendil-works/pi-coding-agent"
    And gg's source imports "@earendil-works/pi-coding-agent"
