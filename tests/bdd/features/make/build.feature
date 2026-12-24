Feature: make build

  @make-build-1.1
  Scenario: make build builds the gg binary with the project's nix build
    When I ask make what "make build" would run
    Then the exit code is 0
    And make would run "nix build"
