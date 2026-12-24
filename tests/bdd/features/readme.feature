Feature: readme

  @readme-1.1
  Scenario: gg is a command line tool that lists its commands
    When I run "gg"
    Then the exit code is 2
    And stderr mentions "generate"
    And stderr mentions "lint"

  @readme-1.1
  Scenario: gg rejects a command it does not have
    When I run "gg nope"
    Then the exit code is 2

  @readme-1.2
  Scenario: gg generate hands generation from the specs to the generate skill
    Given a fake claude that records its arguments
    When I run "gg generate"
    Then the exit code is 0
    And claude was run non-interactively with "/generate"

  @readme-1.3
  Scenario: the generate skill generates bdds before src
    Then the claude skill "generate" has the step "Generate bdds" before the step "Generate src"

  @readme-1.4
  Scenario: the build's output is the gg binary
    When I ask make what "make build" would run
    Then the exit code is 0
    And make would run "nix build"
    And the project's nix build is of the rust package "gg"

  @readme-1.5
  Scenario: the project has the claude generate skill that generates gg
    Then the project has a claude skill called "generate"
