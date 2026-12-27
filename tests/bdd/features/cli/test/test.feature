Feature: gg test

  @cli-test-test-1.1
  Scenario: gg test is a command of gg
    When I run "gg"
    Then the exit code is 2
    And stderr mentions "test"

  @cli-test-test-1.1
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
    And stdout, after its progress lines, is:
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

  @cli-test-test-1.1
  Scenario: gg test streams a line as each suite starts and ends, as each bdd feature ends and as each eval ends
    Given a project whose suites hold:
      | unit  | adds numbers                                     | passes |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec | fails  |
      | bdd   | tests/bdd/features/gg/plan.feature: plans a spec | passes |
      | evals | 1.1 verifies the table                           | passes |
      | evals | 2.1 verifies the output                          | fails  |
    When I run "gg test"
    Then the exit code is 1
    And the progress lines on stdout, with each duration as "<n>", are:
      """
      ⏺ unit   running
      ⏺ unit   passed  1 passed, 0 failed (<n>s)
      ⏺ bdd    running 2 features
      ⏺ bdd    tests/bdd/features/gg/lint.feature failed (<n>s)
      ⏺ bdd    tests/bdd/features/gg/plan.feature passed (<n>s)
      ⏺ bdd    failed  1 passed, 1 failed (<n>s)
      ⏺ evals  running 2 evals
      ⏺ evals  1.1 verifies the table passed (<n>s)
      ⏺ evals  2.1 verifies the output failed (<n>s)
      ⏺ evals  failed  1 passed, 1 failed (<n>s)
      """

  @cli-test-test-1.1
  Scenario: gg test shows each progress line as it happens, while its suites are still running
    Given a project whose suites hold:
      | unit  | adds numbers                                     | passes |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec | waits  |
    When I start "gg test --unit --bdd"
    Then stdout shows "⏺ unit   passed  1 passed, 0 failed" while the bdds are still running
    And stdout shows "⏺ bdd    running 1 features" while the bdds are still running
    When the bdds are allowed to finish
    Then gg finishes with exit code 0
    And stdout mentions "⏺ bdd    tests/bdd/features/gg/lint.feature passed"
    And stdout mentions "Test: success. 2 of 2 suites passed"

  @cli-test-test-1.1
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
    And stdout, after its progress lines, is:
      """
      suite  result  passed  failed
      unit   passed  2       0
      bdd    passed  1       0
      evals  passed  2       0

      Test: success. 3 of 3 suites passed, 5 tests passed, 0 failed.
      """

  @cli-test-test-1.1
  Scenario: gg test lists the unit tests that fail
    Given a project whose suites hold:
      | unit  | adds numbers                                     | fails  |
      | unit  | subtracts numbers                                | passes |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec | passes |
      | evals | 2.1 verifies the output                          | passes |
    When I run "gg test"
    Then the exit code is 1
    And stdout, after its progress lines, is:
      """
      suite  result  passed  failed
      unit   failed  1       1
      bdd    passed  1       0
      evals  passed  1       0

        # unit
        - adds numbers

      Test: failure. 2 of 3 suites passed, 3 tests passed, 1 failed.
      """

  @cli-test-test-1.1
  Scenario: gg test fails a suite that cannot be run
    Given a project whose suites hold:
      | unit  | adds numbers                                     | passes |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec | passes |
    When I run "gg test --evals"
    Then the exit code is 1
    And stdout mentions "evals  failed"
    And stdout mentions "  # evals"
    And stdout mentions "Test: failure. 0 of 1 suites passed"

  @cli-test-test-1.2
  Scenario: gg test deletes the temporary files its suites create once they complete
    Given a project whose suites each create a temporary file, then pass
    When I run "gg test"
    Then the exit code is 0
    And stdout mentions "Test: success. 3 of 3 suites passed"
    And the suites created 3 temporary files
    And none of the temporary files the suites created exist

  @cli-test-test-1.2
  Scenario: gg test deletes the temporary files its suites create when they fail
    Given a project whose suites each create a temporary file, then fail
    When I run "gg test"
    Then the exit code is 1
    And stdout mentions "Test: failure. 0 of 3 suites passed"
    And the suites created 3 temporary files
    And none of the temporary files the suites created exist

  @cli-test-test-1.2
  Scenario: gg test deletes only the temporary files of the suites it runs, keeping the files they create in the project
    Given a project whose suites each create a temporary file, then pass
    When I run "gg test --unit"
    Then the exit code is 0
    And the suites created 1 temporary file
    And none of the temporary files the suites created exist
    And the file "kept-unit" mentions "kept"

  @cli-test-test-3.1
  Scenario: gg test --evals runs just the evals
    Given a project whose suites hold:
      | unit  | adds numbers                                     | fails  |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec | fails  |
      | evals | 2.1 verifies the output                          | passes |
    When I run "gg test --evals"
    Then the exit code is 0
    And stdout, after its progress lines, is:
      """
      suite  result  passed  failed
      evals  passed  1       0

      Test: success. 1 of 1 suites passed, 1 tests passed, 0 failed.
      """

  @cli-test-test-3.2
  Scenario: gg test --bdd runs just the bdds
    Given a project whose suites hold:
      | unit  | adds numbers                                     | fails  |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec | fails  |
      | evals | 2.1 verifies the output                          | fails  |
    When I run "gg test --bdd"
    Then the exit code is 1
    And stdout, after its progress lines, is:
      """
      suite  result  passed  failed
      bdd    failed  0       1

        # bdd
        - tests/bdd/features/gg/lint.feature: lints a spec

      Test: failure. 0 of 1 suites passed, 0 tests passed, 1 failed.
      """

  @cli-test-test-3.3
  Scenario: gg test --unit runs just the unit tests
    Given a project whose suites hold:
      | unit  | adds numbers                                     | passes |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec | fails  |
      | evals | 2.1 verifies the output                          | fails  |
    When I run "gg test --unit"
    Then the exit code is 0
    And stdout, after its progress lines, is:
      """
      suite  result  passed  failed
      unit   passed  1       0

      Test: success. 1 of 1 suites passed, 1 tests passed, 0 failed.
      """

  @cli-test-test-3.1 @cli-test-test-3.2 @cli-test-test-3.3
  Scenario: gg test runs the suites its flags name, together
    Given a project whose suites hold:
      | unit  | adds numbers                                     | passes |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec | passes |
      | evals | 2.1 verifies the output                          | fails  |
    When I run "gg test --unit --bdd"
    Then the exit code is 0
    And stdout, after its progress lines, is:
      """
      suite  result  passed  failed
      unit   passed  1       0
      bdd    passed  1       0

      Test: success. 2 of 2 suites passed, 2 tests passed, 0 failed.
      """

  @cli-test-test-2.1
  Scenario: the evals have an eval running gg test and verifying its output matches the template
    Then the eval harness has the eval "cli-test-test-2.1" "runs `gg test` and verifies its output matches `./output.tpl`"
    And the eval harness checks gg test output against "specs/cli/test/output.tpl"
    And the eval harness runs gg with the arguments "test"

  @cli-test-test-2.1
  Scenario: the eval accepts gg test output that matches the template
    Then the eval harness accepts as gg test output:
      """
      ⏺ unit   running
      ⏺ unit   passed  12 passed, 0 failed (0.4s)
      ⏺ bdd    running 3 features
      ⏺ bdd    tests/bdd/features/gg/plan.feature passed (1.2s)
      ⏺ bdd    tests/bdd/features/gg/lint.feature failed (0.3s)
      ⏺ bdd    tests/bdd/features/gg/state.feature failed (2s)
      ⏺ bdd    failed  2 passed, 2 failed (3.5s)
      ⏺ evals  running 2 evals
      ⏺ evals  1.1 verifies the table passed (0.1s)
      ⏺ evals  2.1 verifies the output failed (0.2s)
      ⏺ evals  failed  1 passed, 1 failed (0.3s)

      suite  result  passed  failed
      unit   passed  12      0
      bdd    failed  2       2
      evals  failed  1       1

        # bdd
        - tests/bdd/features/gg/lint.feature: lints a spec
        - tests/bdd/features/gg/state.feature: shows the state

        # evals
        - 2.1 verifies the output

      Test: failure. 1 of 3 suites passed, 15 tests passed, 3 failed.
      """

  @cli-test-test-2.1
  Scenario: the eval of gg test passes with the gg under test
    Then the eval harness's eval "cli-test-test-2.1" passes with the gg under test

  @cli-test-test-2.1
  Scenario: the eval of gg test passes when make runs the evals, as make evals does
    Then the eval harness's eval "cli-test-test-2.1" passes with the gg under test, when make runs the harness

  @cli-test-test-2.1
  Scenario: the eval of gg test fails with a gg that does nothing
    Then the eval harness's eval "cli-test-test-2.1" fails with a gg that does nothing

  @cli-test-test-2.1
  Scenario Outline: the eval rejects gg test output that does not match the template
    Then the eval harness rejects as gg test output "<output>"

    Examples:
      | output                                                                                    |
      | \nsuite  result  passed  failed\nunit   passed  1       0\n\nTest: success. 1 of 1 suites passed, 1 tests passed, 0 failed. |
      | Test: failure. 1 of 3 suites passed, 2 tests passed, 3 failed.                            |
      | \n⏺ unit   running\n⏺ unit   passed  1 passed, 0 failed (1s)\n\nsuite  result  passed  failed\nunit   passed  1       0\n\nTest: success. 1 of 1 suites passed, 1 tests passed, 0 failed. |
