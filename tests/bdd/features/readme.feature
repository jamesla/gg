Feature: readme

  @readme-1.1
  Scenario: gg is a command line tool that lists its commands
    When I run "gg"
    Then the exit code is 2
    And stderr mentions "generate"
    And stderr mentions "plan"
    And stderr mentions "apply"

  @readme-1.1
  Scenario: gg rejects a command it does not have
    When I run "gg nope"
    Then the exit code is 2

  @readme-1.2
  Scenario: gg generate generates from the specs as the generate skill says
    Given a fake model that in turn:
      | says | done |
    When I run "gg generate"
    Then the exit code is 0
    And the model was asked to follow the skill "generate"

  @readme-1.3
  Scenario: bdds are generated from the specs, by gg plan, before gg generate generates src
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      """
    And a fake model that in turn:
      | says   | []                           |
      | ends   |                              |
      | writes | tests/bdd/features/a.feature |
      | says   | I wrote the bdd.             |
      | ends   |                              |
      | says   | done                         |
    When I run "gg generate"
    Then the exit code is 1
    And stderr is "gg: refusing to generate: 1 specs are missing a bdd (specs/a.md). Run `gg plan` first."
    And the model was not asked
    When I run "gg plan"
    Then the exit code is 0
    And the file "tests/bdd/features/a.feature" contains:
      """
      written by the agent
      """
    When I run "gg generate"
    Then the exit code is 0
    And stdout is "⏺ done"
    And the model was asked, in its request 4, to follow the skill "generate"

  @readme-1.3
  Scenario: the generate skill reads the bdds before it generates src
    Then the skill "generate" has the step "Check the bdds" before the step "Generate src"

  @readme-1.4
  Scenario: the build's output is the gg binary
    When I ask make what "make build" would run
    Then the exit code is 0
    And make would run "nix build"
    And the project's nix build is of the typescript package "gg"

  @readme-1.5
  Scenario: the project has the claude generate skill that generates gg
    Then the project has a skill called "generate"
