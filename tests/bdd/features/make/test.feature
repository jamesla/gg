Feature: make test

  @make-test-1.1
  Scenario: make test runs the claude e2e skill
    When I ask make what "make test" would run
    Then the exit code is 0
    And make would run "claude -p /e2e"
    And the project has a claude skill called "e2e"
