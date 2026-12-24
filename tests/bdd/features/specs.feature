Feature: specs

  @specs-1.1
  Scenario: gg is written in rust
    Then the project's nix build is of the rust package "gg"

  @specs-1.2
  Scenario: gg's command line is defined with usage-rs
    Then the project depends on the rust library "usage-lib"
    When I run "gg"
    Then the exit code is 2
    And stderr mentions "Usage: gg"

  @specs-1.3
  Scenario: the project is developed and built with a nix flake
    Then the project's nix flake has a development shell and a package
    When I ask make what "make build" would run
    Then make would run "nix build"

  @specs-1.4
  Scenario: the bdds are written in gherkin
    Then every bdd of the project is a gherkin feature

  @specs-1.6
  Scenario: the claude executable is configured through the environment
    Given a fake claude that records its arguments
    When I run "gg lint"
    Then the exit code is 0
    And claude was run non-interactively with "/lint"

  @specs-1.6
  Scenario: claude's output goes to stdout and gg's own messages to stderr
    Given a fake claude that says "hello" and exits with 3
    When I run "gg generate"
    Then the exit code is 3
    And stdout is "⏺ hello"
    And stderr is empty

  @specs-1.7
  Scenario: the project implements no scripts
    Then no file of the project is a script
    And every claude hook of the project is run by gg

  @specs-1.8
  Scenario: the project's claude skills follow the agentskills.io format
    Then every claude skill of the project has a name and a description in the agentskills.io format

  @specs-1.8
  Scenario: the project's claude skills include evals
    Then every claude skill of the project has evals in the agentskills.io format

  @specs-1.10
  Scenario: the project's claude skills disclose their details progressively
    Then every claude skill of the project keeps its instructions short and links the files that hold its details
