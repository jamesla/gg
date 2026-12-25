Feature: makefile

  @make-1.1
  Scenario: make build builds the gg binary with the project's nix build
    When I ask make what "make build" would run
    Then the exit code is 0
    And make would run "nix build"
    And the project's nix build is of the typescript package "gg"

  @make-1.2
  Scenario: make evals runs the eval harness, against the real model, and no bdds
    When I ask make what "make evals" would run
    Then the exit code is 0
    And make would run "nix develop -c bun evals/e2e.ts"
    And make would run no command that runs "cucumber-js"
    And make would run no command that runs "claude"
    And the eval harness runs the gg binary "result/bin/gg"
    And the eval harness does not mention "GG_MODEL"
