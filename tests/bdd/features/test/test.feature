Feature: gg test

  @test-test-1.1
  Scenario: gg test is a command of gg
    When I run "gg"
    Then the exit code is 2
    And stderr mentions "test"

  @test-test-1.1
  Scenario: gg test runs the unit tests, the bdds and the evals and shows their results as its template does
    Given a project whose suites hold:
      | unit  | adds numbers                                        | passes |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec    | fails  |
      | bdd   | tests/bdd/features/gg/lint.feature: lints nothing   | passes |
      | bdd   | tests/bdd/features/gg/state.feature: shows the state | fails  |
      | evals | 2.1 verifies the output                             | fails  |
    When I run "gg test"
    Then the exit code is 1
    And stderr is empty
    And stdout, after the blank line it starts with, is:
      """
      suite  result  passed  failed
      unit   passed  1       0
      bdd    failed  1       2
      evals  failed  0       1

        # bdd
        - tests/bdd/features/gg/lint.feature: lints a spec
        - tests/bdd/features/gg/state.feature: shows the state

        # evals
        - 2.1 verifies the output

      Test: failure. 1 of 3 suites passed, 2 tests passed, 3 failed.
      """

  @test-test-1.1
  Scenario: gg test succeeds when every suite passes
    Given a project whose suites hold:
      | unit  | adds numbers                                     | passes |
      | unit  | subtracts numbers                                | passes |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec | passes |
      | evals | 2.1 verifies the output                          | passes |
      | evals | 2.2 verifies the table                           | passes |
    When I run "gg test"
    Then the exit code is 0
    And stderr is empty
    And stdout, after the blank line it starts with, is:
      """
      suite  result  passed  failed
      unit   passed  2       0
      bdd    passed  1       0
      evals  passed  2       0

      Test: success. 3 of 3 suites passed, 5 tests passed, 0 failed.
      """

  @test-test-1.1
  Scenario: gg test lists the unit tests that fail
    Given a project whose suites hold:
      | unit  | adds numbers                                     | fails  |
      | unit  | subtracts numbers                                | passes |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec | passes |
      | evals | 2.1 verifies the output                          | passes |
    When I run "gg test"
    Then the exit code is 1
    And stdout, after the blank line it starts with, is:
      """
      suite  result  passed  failed
      unit   failed  1       1
      bdd    passed  1       0
      evals  passed  1       0

        # unit
        - adds numbers

      Test: failure. 2 of 3 suites passed, 3 tests passed, 1 failed.
      """

  @test-test-1.1
  Scenario: gg test fails a suite that cannot be run
    Given a project whose suites hold:
      | unit  | adds numbers                                     | passes |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec | passes |
    When I run "gg test --evals"
    Then the exit code is 1
    And stdout mentions "evals  failed"
    And stdout mentions "  # evals"
    And stdout mentions "Test: failure. 0 of 1 suites passed"

  @test-test-3.1
  Scenario: gg test --evals runs just the evals
    Given a project whose suites hold:
      | unit  | adds numbers                                     | fails  |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec | fails  |
      | evals | 2.1 verifies the output                          | passes |
    When I run "gg test --evals"
    Then the exit code is 0
    And stdout, after the blank line it starts with, is:
      """
      suite  result  passed  failed
      evals  passed  1       0

      Test: success. 1 of 1 suites passed, 1 tests passed, 0 failed.
      """

  @test-test-3.2
  Scenario: gg test --bdd runs just the bdds
    Given a project whose suites hold:
      | unit  | adds numbers                                     | fails  |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec | fails  |
      | evals | 2.1 verifies the output                          | fails  |
    When I run "gg test --bdd"
    Then the exit code is 1
    And stdout, after the blank line it starts with, is:
      """
      suite  result  passed  failed
      bdd    failed  0       1

        # bdd
        - tests/bdd/features/gg/lint.feature: lints a spec

      Test: failure. 0 of 1 suites passed, 0 tests passed, 1 failed.
      """

  @test-test-3.3
  Scenario: gg test --unit runs just the unit tests
    Given a project whose suites hold:
      | unit  | adds numbers                                     | passes |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec | fails  |
      | evals | 2.1 verifies the output                          | fails  |
    When I run "gg test --unit"
    Then the exit code is 0
    And stdout, after the blank line it starts with, is:
      """
      suite  result  passed  failed
      unit   passed  1       0

      Test: success. 1 of 1 suites passed, 1 tests passed, 0 failed.
      """

  @test-test-3.1 @test-test-3.2 @test-test-3.3
  Scenario: gg test runs the suites its flags name, together
    Given a project whose suites hold:
      | unit  | adds numbers                                     | passes |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec | passes |
      | evals | 2.1 verifies the output                          | fails  |
    When I run "gg test --unit --bdd"
    Then the exit code is 0
    And stdout, after the blank line it starts with, is:
      """
      suite  result  passed  failed
      unit   passed  1       0
      bdd    passed  1       0

      Test: success. 2 of 2 suites passed, 2 tests passed, 0 failed.
      """

  @test-test-2.1
  Scenario: the evals have an eval running make test and verifying its output matches the template
    Then the eval harness has the eval "test-test-2.1" "runs `make test` and verifies its output matches ./output.tpl"
    And the eval harness checks gg test output against "specs/test/output.tpl"
    And the eval harness runs "make" with "test"

  @test-test-2.1
  Scenario: the eval of make test passes with the gg under test
    Then the eval harness's eval "test-test-2.1" passes with the gg under test

  @test-test-2.1
  Scenario: the eval of make test passes when make runs the evals, as make evals does
    Then the eval harness's eval "test-test-2.1" passes with the gg under test, when make runs the harness

  @test-test-2.1
  Scenario Outline: the eval rejects gg test output that does not match the template
    Then the eval harness rejects as gg test output "<output>"

    Examples:
      | output                                                                                    |
      | \nsuite  result  passed  failed\nunit   passed  1       0\n\nTest: success. 1 of 1 suites passed, 1 tests passed, 0 failed. |
      | Test: failure. 1 of 3 suites passed, 2 tests passed, 3 failed.                            |
