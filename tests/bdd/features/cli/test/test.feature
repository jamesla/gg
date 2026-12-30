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
      | evals | gg-suite-2.2 verifies the output                             | fails  |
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
        - gg-suite-2.2 verifies the output

      Test: failure. 1 of 3 suites passed, 2 tests passed, 3 failed.
      """

  @cli-test-test-1.1
  Scenario: gg test streams a line as each suite starts and ends, as each bdd feature ends and as each eval ends
    Given a project whose suites hold:
      | unit  | adds numbers                                     | passes |
      | unit  | subtracts numbers                                | fails  |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec | fails  |
      | bdd   | tests/bdd/features/gg/plan.feature: plans a spec | passes |
      | evals | gg-suite-2.1 verifies the table                           | passes |
      | evals | gg-suite-2.2 verifies the output                          | fails because the output has no summary line |
    When I run "gg test"
    Then the exit code is 1
    And the progress lines on stdout, with each duration and token count as "<n>", are:
      """
      ⏺ unit   running
      ⏺ unit   failed  1 passed, 1 failed (<n>s)
        ⎿ subtracts numbers
          it fails
      ⏺ bdd    running 2 features
      ⏺ bdd    tests/bdd/features/gg/lint.feature failed (<n>s)
        ⎿ lints a spec
          Given it fails
          it fails
      ⏺ bdd    tests/bdd/features/gg/plan.feature passed (<n>s)
      ⏺ bdd    failed  1 passed, 1 failed (<n>s)
      ⏺ evals  running 2 evals
      ⏺ evals  gg-suite-2.1 verifies the table passed (<n>s, <n> tokens)
      ⏺ evals  gg-suite-2.2 verifies the output failed (<n>s, <n> tokens)
        ⎿ the output has no summary line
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
      | evals | gg-suite-2.2 verifies the output                          | passes |
      | evals | gg-suite-2.3 verifies the table                           | passes |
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
      | evals | gg-suite-2.2 verifies the output                          | passes |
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
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 2. evals
      - 2.1 lints a spec
      """
    When I run "gg test --evals"
    Then the exit code is 1
    And stdout mentions "evals  failed"
    And stdout mentions "  # evals"
    And stdout mentions "Test: failure. 0 of 1 suites passed"

  @cli-test-test-1.3
  Scenario: gg test runs the suites with the test runner compiled into gg, needing no bun of the project's
    Given a project whose suites hold:
      | unit  | adds numbers                                     | passes |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec | passes |
      | evals | gg-suite-2.2 verifies the output                          | passes |
    When I run "gg test" with "PATH" set to "/usr/bin:/bin"
    Then the exit code is 0
    And stdout mentions "Test: success. 3 of 3 suites passed, 3 tests passed, 0 failed."

  @cli-test-test-1.3 @cli-test-test-1.3.3
  Scenario: gg test runs a project's suites with none of its packages installed and no bun on the PATH
    Given a project with no packages installed whose suites hold:
      | unit  | adds numbers                                     | passes |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec | passes |
      | bdd   | tests/bdd/features/gg/plan.feature: plans a spec | fails  |
      | evals | gg-suite-2.2 verifies the output                          | passes |
    When I run "gg test" with "PATH" set to "/usr/bin:/bin"
    Then the exit code is 1
    And stdout, after its progress lines, is:
      """
      suite  result  passed  failed
      unit   passed  1       0
      bdd    failed  1       1
      evals  passed  1       0

        # bdd
        - tests/bdd/features/gg/plan.feature: plans a spec

      Test: failure. 2 of 3 suites passed, 3 tests passed, 1 failed.
      """

  @cli-test-test-1.3.1
  Scenario: gg test runs the bdds through cucumber's programmatic api, compiled into gg
    Then the project depends on the library "@cucumber/cucumber"
    And the src of gg test runs the bdds through "@cucumber/cucumber/api"

  @cli-test-test-1.3.1 @cli-test-test-1.3.3
  Scenario: gg test runs the bdds as the project's cucumber config says, with none of its packages installed
    Given a project with no packages installed whose suites hold:
      | bdd | tests/bdd/features/gg/lint.feature: lints a spec   | passes |
      | bdd | tests/bdd/features/gg/plan.feature: plans a spec   | passes |
    And the project's cucumber config runs only the scenarios tagged "not @skipped"
    And a file "tests/bdd/features/gg/skip.feature" containing:
      """
      @skipped
      Feature: skipped

        Scenario: is skipped
          Given it fails
      """
    When I run "gg test --bdd" with "PATH" set to "/usr/bin:/bin"
    Then the exit code is 0
    And stdout mentions "⏺ bdd    running 2 features"
    And stdout mentions "Test: success. 1 of 1 suites passed, 2 tests passed, 0 failed."

  @cli-test-test-1.3.3
  Scenario: a project's step definitions use cucumber's hooks, world and data tables without the project installing cucumber
    Given a project with no packages installed whose step definitions use cucumber's hooks, world and data tables
    When I run "gg test --bdd" with "PATH" set to "/usr/bin:/bin"
    Then the exit code is 0
    And stdout mentions "Test: success. 1 of 1 suites passed, 1 tests passed, 0 failed."

  @cli-test-test-1.3.2 @cli-test-test-1.3.3
  Scenario: gg test runs the unit tests with the bun runtime, as bun test does, with none of the project's packages installed
    Given a project with no packages installed whose unit tests use the bun runtime
    And a file "bunfig.toml" containing:
      """
      [test]
      root = "src"
      """
    And a file "tests/outside.test.ts" containing:
      """
      import { test } from "bun:test";
      test("is outside the root bun test runs", () => {
        throw new Error("bun test does not run it");
      });
      """
    When I run "gg test --unit" with "PATH" set to "/usr/bin:/bin"
    Then the exit code is 0
    And stdout, after its progress lines, is:
      """
      suite  result  passed  failed
      unit   passed  2       0

      Test: success. 1 of 1 suites passed, 2 tests passed, 0 failed.
      """

  @cli-test-test-1.3.5
  Scenario: gg test shows the same results whether or not the project installed cucumber and bun
    Given a project whose suites hold:
      | unit  | adds numbers                                     | passes |
      | unit  | subtracts numbers                                | fails  |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec | passes |
      | bdd   | tests/bdd/features/gg/plan.feature: plans a spec | fails  |
      | evals | gg-suite-2.2 verifies the output                          | fails  |
    When I run "gg test"
    And the project's packages are uninstalled
    And I run "gg test" with "PATH" set to "/usr/bin:/bin"
    Then the exit code is 1
    And stdout, after its progress lines, is the same as the first run's

  @cli-test-test-1.7
  Scenario: gg test runs the bdds without the GG_BIN it inherits, so they run the gg built from the project
    Given a project whose suites hold:
      | bdd | tests/bdd/features/gg/lint.feature: lints a spec | passes |
    And a file "tests/bdd/main.ts" containing:
      """
      import { Given } from "@cucumber/cucumber";
      Given("it passes", () => {
        if (process.env.GG_BIN !== undefined) throw new Error(`runs the gg named by GG_BIN: ${process.env.GG_BIN}`);
      });
      """
    When I run "gg test --bdd" with "GG_BIN" set to "/elsewhere/gg"
    Then the exit code is 0
    And stdout mentions "Test: success. 1 of 1 suites passed, 1 tests passed, 0 failed."

  @cli-test-test-1.7
  Scenario: gg test runs the evals without the GG_BIN it inherits, so they run the gg built from the project
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file "specs/gg/run.md" containing:
      """
      # run

      ## 2. evals
      - 2.1 runs the gg built from the project
      """
    And the eval agent, on the prompt "runs the gg built from the project", in turn:
      | runs | echo "GG_BIN is ${GG_BIN:-un}set" |
      | says | done                             |
    And a fake model that grades an eval passed only when it is told "GG_BIN is unset"
    When I run "gg test --evals" with "GG_BIN" set to "/elsewhere/gg"
    Then the exit code is 0
    And stdout mentions "Test: success. 1 of 1 suites passed, 1 tests passed, 0 failed."

  @cli-test-test-1.4
  Scenario: gg test reports why each eval that failed did
    Given a project whose suites hold:
      | evals | gg-suite-2.1 verifies the table  | passes                                       |
      | evals | gg-suite-2.2 verifies the output | fails because the output has no summary line |
    When I run "gg test --evals"
    Then the exit code is 1
    And stdout, after its progress lines, is:
      """
      suite  result  passed  failed
      evals  failed  1       1

        # evals
        - gg-suite-2.2 verifies the output
          why: the output has no summary line

      Test: failure. 0 of 1 suites passed, 1 tests passed, 1 failed.
      """

  @cli-test-test-1.4
  Scenario: the eval harness says why each eval that failed did, for gg test to report
    Then the eval harness says why an eval failed, after its number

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

  @cli-test-test-1.8
  Scenario: gg test deletes the temporary files its suites create even when they are read-only, in read-only folders
    Given a project whose suites each create a read-only temporary file in a read-only folder, then pass
    When I run "gg test"
    Then the exit code is 0
    And stdout mentions "Test: success. 3 of 3 suites passed"
    And the suites created 3 temporary files
    And none of the temporary files the suites created exist

  @cli-test-test-1.8
  Scenario: gg test deletes the read-only temporary files its suites create when they fail
    Given a project whose suites each create a read-only temporary file in a read-only folder, then fail
    When I run "gg test"
    Then the exit code is 1
    And stdout mentions "Test: failure. 0 of 3 suites passed"
    And the suites created 3 temporary files
    And none of the temporary files the suites created exist

  @cli-test-test-3.1
  Scenario: gg test --evals runs just the evals
    Given a project whose suites hold:
      | unit  | adds numbers                                     | fails  |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec | fails  |
      | evals | gg-suite-2.2 verifies the output                          | passes |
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
      | evals | gg-suite-2.2 verifies the output                          | fails  |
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

  @cli-test-test-3.6
  Scenario: gg test --unit runs only the unit tests
    Given a project whose suites hold:
      | unit  | adds numbers                                     | passes |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec | fails  |
      | evals | gg-suite-2.2 verifies the output                          | fails  |
    When I run "gg test --unit"
    Then the exit code is 0
    And stdout, after its progress lines, is:
      """
      suite  result  passed  failed
      unit   passed  1       0

      Test: success. 1 of 1 suites passed, 1 tests passed, 0 failed.
      """

  @cli-test-test-3.1 @cli-test-test-3.2 @cli-test-test-3.6
  Scenario: gg test runs the suites its flags name, together
    Given a project whose suites hold:
      | unit  | adds numbers                                     | passes |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec | passes |
      | evals | gg-suite-2.2 verifies the output                          | fails  |
    When I run "gg test --unit --bdd"
    Then the exit code is 0
    And stdout, after its progress lines, is:
      """
      suite  result  passed  failed
      unit   passed  1       0
      bdd    passed  1       0

      Test: success. 2 of 2 suites passed, 2 tests passed, 0 failed.
      """

  @cli-test-test-3.6 @cli-apply-apply-1.10.6
  Scenario: gg test has no --evals-full-suite option, as its options section does not list it
    Given a project whose suites hold:
      | unit  | adds numbers | passes |
    When I run "gg test --evals-full-suite"
    Then the exit code is 2
    And stdout is empty
    And stderr mentions "--evals-full-suite"

  @cli-test-test-3.5
  Scenario: gg test --bdd --spec runs only the bdd of that spec
    Given a project whose suites hold:
      | unit  | adds numbers                                     | fails  |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec | passes |
      | bdd   | tests/bdd/features/gg/plan.feature: plans a spec | fails  |
      | evals | gg-suite-2.2 verifies the output                          | fails  |
    And a file "specs/gg/lint.md" containing:
      """
      # lint
      - 1.1 lints a spec
      """
    When I run "gg test --bdd --spec specs/gg/lint.md"
    Then the exit code is 0
    And stdout mentions "⏺ bdd    running 1 features"
    And stdout does not mention "plan.feature"
    And stdout, after its progress lines, is:
      """
      suite  result  passed  failed
      bdd    passed  1       0

      Test: success. 1 of 1 suites passed, 1 tests passed, 0 failed.
      """

  @cli-test-test-3.5
  Scenario: gg test --bdd --spec fails a spec that has no bdd
    Given a project whose suites hold:
      | bdd   | tests/bdd/features/gg/plan.feature: plans a spec | passes |
    And a file "specs/gg/lint.md" containing:
      """
      # lint
      - 1.1 lints a spec
      """
    When I run "gg test --bdd --spec specs/gg/lint.md"
    Then the exit code is 1
    And stdout mentions "tests/bdd/features/gg/lint.feature does not exist"
    And stdout mentions "Test: failure. 0 of 1 suites passed"

  @cli-test-test-3.5
  Scenario: gg test --evals --spec runs only the evals of that spec
    Given a project whose suites hold:
      | unit  | adds numbers              | fails  |
      | evals | gg-lint-2.1 lints a spec  | passes |
      | evals | gg-plan-2.1 plans a spec  | fails  |
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 2. evals
      - 2.1 lints a spec
      """
    When I run "gg test --evals --spec specs/gg/lint.md"
    Then the exit code is 0
    And stdout, after its progress lines, is:
      """
      suite  result  passed  failed
      evals  passed  1       0

      Test: success. 1 of 1 suites passed, 1 tests passed, 0 failed.
      """

  @cli-test-test-3.5
  Scenario: the eval harness runs only the evals of the spec it is given
    Then the eval harness, given the spec "specs/cli/test/test.md", runs only the evals:
      | cli-test-test-2.1 |
      | cli-test-test-2.2 |
      | cli-test-test-2.3 |
      | cli-test-test-2.5 |
      | cli-test-test-2.6 |
      | cli-test-test-2.7 |
    And the eval harness, given the spec "specs/cli/state/state.md", runs no evals
    And the eval harness, given no spec, runs every eval

  @cli-test-test-3.5
  Scenario: gg test --unit --spec runs only the unit tests of that spec's feature folder
    Given a project whose suites hold:
      | bdd   | tests/bdd/features/gg/plan.feature: plans a spec | fails |
    And a file "specs/gg/lint/lint.md" containing:
      """
      # lint
      - 1.1 lints a spec
      """
    And a file "src/lint/lint.test.ts" containing:
      """
      import { test } from "bun:test";
      test("lints a spec", () => {});
      """
    And a file "src/plan/plan.test.ts" containing:
      """
      import { test } from "bun:test";
      test("plans a spec", () => {
        throw new Error("it fails");
      });
      """
    When I run "gg test --unit --spec specs/gg/lint/lint.md"
    Then the exit code is 0
    And stdout, after its progress lines, is:
      """
      suite  result  passed  failed
      unit   passed  1       0

      Test: success. 1 of 1 suites passed, 1 tests passed, 0 failed.
      """

  @cli-test-test-3.5
  Scenario: gg test --spec runs only with a test type option
    Given a project whose suites hold:
      | unit  | adds numbers | passes |
    And a file "specs/gg/lint.md" containing:
      """
      # lint
      - 1.1 lints a spec
      """
    When I run "gg test --spec specs/gg/lint.md"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "--spec runs only that spec's tests of a test type"

  @cli-test-test-3.5
  Scenario: gg test --spec refuses what is not a spec file of the project
    Given a project whose suites hold:
      | unit  | adds numbers | passes |
    When I run "gg test --bdd --spec specs/nope.md"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "specs/nope.md is not a spec file of the project"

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
      ⏺ unit   failed  12 passed, 2 failed (0.4s)
        ⎿ subtracts
          it fails
        ⎿ divides
          it fails
      ⏺ bdd    running 3 features
      ⏺ bdd    tests/bdd/features/gg/plan.feature passed (1.2s)
      ⏺ bdd    tests/bdd/features/gg/lint.feature failed (0.3s)
        ⎿ lints a spec
          Given it fails
          it fails
      ⏺ bdd    tests/bdd/features/gg/state.feature failed (2s)
        ⎿ shows the state
          Given it fails
          it fails
        ⎿ lists the items
          Given it fails
          it fails
      ⏺ bdd    failed  2 passed, 3 failed (3.5s)
      ⏺ evals  running 2 evals
      ⏺ evals  cli-test-test-1.1 verifies the table passed (0.1s, 1200 tokens)
      ⏺ evals  cli-test-test-2.1 verifies the output failed (0.2s, 3400 tokens)
        ⎿ the output has no summary line
      ⏺ evals  failed  1 passed, 1 failed (0.3s)

      suite  result  passed  failed
      unit   failed  12      2
      bdd    failed  2       3
      evals  failed  1       1

        # unit
        - subtracts
        - divides

        # bdd
        - tests/bdd/features/gg/lint.feature: lints a spec
        - tests/bdd/features/gg/state.feature: shows the state
        - tests/bdd/features/gg/state.feature: lists the items

        # evals
        - cli-test-test-2.1 verifies the output

      Warning: stubbed, may not be representative of the real endpoint.

        # bdd
        - tests/bdd/features/gg/plan.feature: plans a spec

        # evals
        - cli-test-test-1.1 verifies the table

      Test: failure. 0 of 3 suites passed, 15 tests passed, 6 failed.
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

  @cli-test-test-1.5 @cli-test-test-1.6
  Scenario: gg test warns, after the results, that the marked tests that ran may not be representative
    Given a project whose suites hold:
      | unit  | adds numbers                                         | passes |          |
      | bdd   | tests/bdd/features/gg/plan.feature: plans a spec     | passes | stubbed  |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec     | fails  |          |
      | evals | gg-suite-2.1 verifies the table                               | passes | stubbed  |
      | evals | gg-suite-2.2 verifies the output                              | fails  |          |
    When I run "gg test"
    Then the exit code is 1
    And stderr is empty
    And stdout, after its progress lines, is:
      """
      suite  result  passed  failed
      unit   passed  1       0
      bdd    failed  1       1
      evals  failed  1       1

        # bdd
        - tests/bdd/features/gg/lint.feature: lints a spec

        # evals
        - gg-suite-2.2 verifies the output

      Warning: stubbed, may not be representative of the real endpoint.

        # bdd
        - tests/bdd/features/gg/plan.feature: plans a spec

        # evals
        - gg-suite-2.1 verifies the table

      Test: failure. 1 of 3 suites passed, 3 tests passed, 2 failed.
      """

  @cli-test-test-1.5 @cli-test-test-1.6
  Scenario: gg test lists a marked test that failed among the failures and in the warning
    Given a project whose suites hold:
      | evals | gg-suite-2.1 verifies the table | fails | stubbed |
    When I run "gg test --evals"
    Then the exit code is 1
    And stdout, after its progress lines, is:
      """
      suite  result  passed  failed
      evals  failed  0       1

        # evals
        - gg-suite-2.1 verifies the table

      Warning: stubbed, may not be representative of the real endpoint.

        # evals
        - gg-suite-2.1 verifies the table

      Test: failure. 0 of 1 suites passed, 0 tests passed, 1 failed.
      """

  @cli-test-test-1.5 @cli-test-test-1.6
  Scenario: gg test shows its progress lines without the mark of a marked eval
    Given a project whose suites hold:
      | evals | gg-suite-2.1 verifies the table | passes | stubbed |
    When I run "gg test --evals"
    Then the exit code is 0
    And stdout mentions "⏺ evals  gg-suite-2.1 verifies the table passed"
    And stdout does not mention "# stubbed"

  @cli-test-test-1.6
  Scenario: gg test shows no warning when no marked test ran
    Given a project whose suites hold:
      | unit  | adds numbers                                     | passes |
      | bdd   | tests/bdd/features/gg/lint.feature: lints a spec | passes |
      | evals | gg-suite-2.2 verifies the output                          | passes |
    When I run "gg test"
    Then the exit code is 0
    And stdout does not mention "Warning"

  @cli-test-test-1.6
  Scenario: gg test warns only of the marked tests that ran
    Given a project whose suites hold:
      | bdd   | tests/bdd/features/gg/plan.feature: plans a spec | passes | stubbed |
      | evals | gg-suite-2.1 verifies the table                           | passes |         |
    When I run "gg test --evals"
    Then the exit code is 0
    And stdout does not mention "Warning"

  @cli-test-test-1.5
  Scenario: the eval harness marks the evals whose result depends on how a stubbed endpoint would really behave
    Then the eval harness marks the eval "cli-plan-plan-2.1" stubbed
    And the eval harness marks the eval "cli-apply-apply-2.3" stubbed
    And the eval harness does not mark the eval "cli-state-add-add-2.1" stubbed

  @cli-test-test-2.2
  Scenario: the evals have an eval of the warning listing only the marked eval
    Then the eval harness has the eval "cli-test-test-2.2" "runs `gg test` on a project with one marked and one unmarked eval and the warning lists only the marked one"
    And the eval harness runs gg with the arguments "test"

  @cli-test-test-2.2
  Scenario: the eval of the warning passes with the gg under test
    Then the eval harness's eval "cli-test-test-2.2" passes with the gg under test

  @cli-test-test-2.2
  Scenario: the eval of the warning fails with a gg that does nothing
    Then the eval harness's eval "cli-test-test-2.2" fails with a gg that does nothing

  @cli-test-test-1.9
  Scenario: gg test runs each item of every spec file's evals section as a prompt to a pi agent, with no eval command
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 1. requirements
      - 1.1 lints a spec

      ## 2. evals
      - 2.1 lints a spec with no issues
      - 2.2 lints a spec with a typo
      """
    And a file "specs/gg/plan/plan.md" containing:
      """
      # plan

      ## 1. requirements
      - 1.1 plans a spec

      ## 2. evals
      - 2.1 plans a spec with no issues
      """
    And the eval agent replies to the prompt "lints a spec with no issues" with "no issues"
    And the eval agent replies to the prompt "lints a spec with a typo" with "1 typo"
    And the eval agent replies to the prompt "plans a spec with no issues" with "planned"
    And a fake model that grades each eval as:
      | lints a spec with no issues | passed |
      | lints a spec with a typo    | passed |
      | plans a spec with no issues | passed |
    When I run "gg test --evals" with "PATH" set to "/usr/bin:/bin"
    Then the exit code is 0
    And stdout mentions "⏺ evals  running 3 evals"
    And the eval agent was prompted with "lints a spec with no issues"
    And the eval agent was prompted with "lints a spec with a typo"
    And the eval agent was prompted with "plans a spec with no issues"
    And the model was told "1 typo"
    And stdout mentions "Test: success. 1 of 1 suites passed, 3 tests passed, 0 failed."

  @cli-test-test-1.9
  Scenario: gg test runs the eval agent in the project
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 1. requirements
      - 1.1 lints a spec

      ## 2. evals
      - 2.1 lints a spec with no issues
      """
    And a file "marker" containing:
      """
      found the project
      """
    And the eval agent, on the prompt "lints a spec with no issues", in turn:
      | runs | cat marker |
      | says | done       |
    And a fake model that grades an eval passed only when it is told "found the project"
    When I run "gg test --evals"
    Then the exit code is 0
    And stdout mentions "⏺ evals  gg-lint-2.1 lints a spec with no issues passed"
    And stdout mentions "Test: success. 1 of 1 suites passed, 1 tests passed, 0 failed."

  @cli-test-test-1.9
  Scenario: gg test prompts the eval agent with no item of a spec file outside its evals section
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 1. requirements
      - 1.1 lints a spec

      ## 2. evals
      - 2.1 lints a spec with no issues

      ## 3. options
      - 3.1 --fix fixes a spec
      """
    And the eval agent replies to the prompt "lints a spec with no issues" with "no issues"
    And a fake model that grades each eval as:
      | lints a spec with no issues | passed |
    When I run "gg test --evals"
    Then the exit code is 0
    And stdout mentions "⏺ evals  running 1 evals"
    And the eval agent was prompted with "lints a spec with no issues"
    And the eval agent was not prompted with "lints a spec"
    And the eval agent was not prompted with "--fix fixes a spec"
    And stdout mentions "Test: success. 1 of 1 suites passed, 1 tests passed, 0 failed."

  @cli-test-test-1.12
  Scenario: gg test passes or fails each eval it runs as it is graded
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 1. requirements
      - 1.1 lints a spec

      ## 2. evals
      - 2.1 lints a spec with no issues
      - 2.2 lints a spec with a typo
      """
    And the eval agent replies to the prompt "lints a spec with no issues" with "no issues"
    And the eval agent replies to the prompt "lints a spec with a typo" with "no issues"
    And a fake model that grades each eval as:
      | lints a spec with no issues | passed |
      | lints a spec with a typo    | failed |
    When I run "gg test --evals"
    Then the exit code is 1
    And stdout mentions "2.1 lints a spec with no issues passed"
    And stdout mentions "2.2 lints a spec with a typo failed"
    And stdout mentions "Test: failure. 0 of 1 suites passed, 1 tests passed, 1 failed."

  @cli-test-test-1.12
  Scenario: gg test fails an eval graded as failed even when the eval agent's run succeeds
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 1. requirements
      - 1.1 lints a spec

      ## 2. evals
      - 2.1 lints a spec with a typo
      """
    And the eval agent replies to the prompt "lints a spec with a typo" with "no issues"
    And a fake model that grades each eval as:
      | lints a spec with a typo | failed |
    When I run "gg test --evals"
    Then the exit code is 1
    And stdout mentions "2.1 lints a spec with a typo failed"
    And stdout mentions "Test: failure. 0 of 1 suites passed, 0 tests passed, 1 failed."

  @cli-test-test-1.10
  Scenario: gg test reports separately why each failed eval that shares a number with another did
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 1. requirements
      - 1.1 lints a spec

      ## 2. evals
      - 2.1 lints a spec with a typo
      """
    And a file "specs/gg/plan/plan.md" containing:
      """
      # plan

      ## 1. requirements
      - 1.1 plans a spec

      ## 2. evals
      - 2.1 plans a spec with no issues
      """
    And the eval agent replies to the prompt "lints a spec with a typo" with "no issues"
    And the eval agent replies to the prompt "plans a spec with no issues" with "nothing planned"
    And a fake model that grades each eval as:
      | lints a spec with a typo    | failed | the reply misses the typo  |
      | plans a spec with no issues | failed | the reply plans nothing    |
    When I run "gg test --evals"
    Then the exit code is 1
    And stdout mentions "lints a spec with a typo"
    And stdout mentions "why: the reply misses the typo"
    And stdout mentions "plans a spec with no issues"
    And stdout mentions "why: the reply plans nothing"
    And stdout mentions "Test: failure. 0 of 1 suites passed, 0 tests passed, 2 failed."

  @cli-test-test-1.13
  Scenario: gg test runs the evals of the specs with the eval agent, never an eval harness of the project's own
    Given a project whose suites hold:
      | evals | 2.1 runs the project's own harness | fails |
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 1. requirements
      - 1.1 lints a spec

      ## 2. evals
      - 2.1 lints a spec with no issues
      """
    And the eval agent replies to the prompt "lints a spec with no issues" with "no issues"
    And a fake model that grades each eval as:
      | lints a spec with no issues | passed |
    When I run "gg test --evals"
    Then the exit code is 0
    And the eval agent was prompted with "lints a spec with no issues"
    And stdout does not mention "runs the project's own harness"
    And stdout mentions "Test: success. 1 of 1 suites passed, 1 tests passed, 0 failed."

  @cli-test-test-1.14
  Scenario: gg test runs the evals in parallel
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 1. requirements
      - 1.1 lints a spec

      ## 2. evals
      - 2.1 lints a spec with no issues
      - 2.2 lints a spec with a typo
      """
    And the eval agent replies to the prompt "lints a spec with no issues" with "no issues"
    And the eval agent replies to the prompt "lints a spec with a typo" with "1 typo"
    And the eval agent replies to each prompt only once it is running on 2 prompts at once
    And a fake model that grades each eval as:
      | lints a spec with no issues | passed |
      | lints a spec with a typo    | passed |
    When I run "gg test --evals"
    Then the exit code is 0
    And stdout mentions "Test: success. 1 of 1 suites passed, 2 tests passed, 0 failed."

  @cli-test-test-1.15 @cli-test-test-2.7
  Scenario: gg test fails an eval that used more tokens than the default limit, saying how many it used
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 1. requirements
      - 1.1 lints a spec

      ## 2. evals
      - 2.1 lints a spec with no issues
      """
    And the eval agent replies to the prompt "lints a spec with no issues" with "no issues", using 6000 tokens
    And a fake model that grades each eval as:
      | lints a spec with no issues | passed |
    When I run "gg test --evals"
    Then the exit code is 1
    And stdout mentions "gg-lint-2.1 lints a spec with no issues failed"
    And stdout mentions "6000 tokens"
    And stdout mentions "Test: failure. 0 of 1 suites passed, 0 tests passed, 1 failed."

  @cli-test-test-1.15
  Scenario: gg test passes an eval that used fewer tokens than the default limit
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 1. requirements
      - 1.1 lints a spec

      ## 2. evals
      - 2.1 lints a spec with no issues
      """
    And the eval agent replies to the prompt "lints a spec with no issues" with "no issues", using 4000 tokens
    And a fake model that grades each eval as:
      | lints a spec with no issues | passed |
    When I run "gg test --evals"
    Then the exit code is 0
    And stdout mentions "Test: success. 1 of 1 suites passed, 1 tests passed, 0 failed."

  @cli-test-test-1.15
  Scenario: gg test passes an eval that used more tokens than the default limit but fewer than the configured one
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file ".gg.yaml" containing:
      """
      eval_tokens: 10000
      """
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 1. requirements
      - 1.1 lints a spec

      ## 2. evals
      - 2.1 lints a spec with no issues
      """
    And the eval agent replies to the prompt "lints a spec with no issues" with "no issues", using 6000 tokens
    And a fake model that grades each eval as:
      | lints a spec with no issues | passed |
    When I run "gg test --evals"
    Then the exit code is 0
    And stdout mentions "Test: success. 1 of 1 suites passed, 1 tests passed, 0 failed."

  @cli-test-test-1.15
  Scenario: gg test fails an eval that used more tokens than the configured limit, saying how many it used
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file ".gg.yaml" containing:
      """
      eval_tokens: 1000
      """
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 1. requirements
      - 1.1 lints a spec

      ## 2. evals
      - 2.1 lints a spec with no issues
      """
    And the eval agent replies to the prompt "lints a spec with no issues" with "no issues", using 2000 tokens
    And a fake model that grades each eval as:
      | lints a spec with no issues | passed |
    When I run "gg test --evals"
    Then the exit code is 1
    And stdout mentions "gg-lint-2.1 lints a spec with no issues failed"
    And stdout mentions "2000 tokens"
    And stdout mentions "Test: failure. 0 of 1 suites passed, 0 tests passed, 1 failed."

  @cli-test-test-1.16
  Scenario: gg test names each eval by its spec and number, as bdd tags do
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 1. requirements
      - 1.1 lints a spec

      ## 2. evals
      - 2.1 lints a spec with no issues
      """
    And a file "specs/gg/plan/plan.md" containing:
      """
      # plan

      ## 1. requirements
      - 1.1 plans a spec

      ## 2. evals
      - 2.1 plans a spec with no issues
      """
    And the eval agent replies to the prompt "lints a spec with no issues" with "no issues"
    And the eval agent replies to the prompt "plans a spec with no issues" with "planned"
    And a fake model that grades each eval as:
      | lints a spec with no issues | passed |
      | plans a spec with no issues | failed |
    When I run "gg test --evals"
    Then the exit code is 1
    And stdout mentions "⏺ evals  gg-lint-2.1 lints a spec with no issues passed"
    And stdout mentions "⏺ evals  gg-plan-plan-2.1 plans a spec with no issues failed"
    And stdout mentions "  - gg-plan-plan-2.1 plans a spec with no issues"

  @cli-test-test-1.17
  Scenario: gg test sets GG_EVAL for each eval it runs
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 1. requirements
      - 1.1 lints a spec

      ## 2. evals
      - 2.1 lints a spec with no issues
      - 2.2 lints a spec with a typo
      """
    And the eval agent, on the prompt "lints a spec with no issues", in turn:
      | runs | [ -n "$GG_EVAL" ] && echo set > <project>/gg-eval-2.1 |
      | says | done                                                  |
    And the eval agent, on the prompt "lints a spec with a typo", in turn:
      | runs | [ -n "$GG_EVAL" ] && echo set > <project>/gg-eval-2.2 |
      | says | done                                                  |
    And a fake model that grades each eval as:
      | lints a spec with no issues | passed |
      | lints a spec with a typo    | passed |
    When I run "gg test --evals" with "GG_EVAL" set to ""
    Then the exit code is 0
    And the file "gg-eval-2.1" mentions "set"
    And the file "gg-eval-2.2" mentions "set"
    And stdout mentions "Test: success. 1 of 1 suites passed, 2 tests passed, 0 failed."

  @cli-test-test-1.17.1
  Scenario: gg answers from its stubs, never reaching the real endpoint, when GG_EVAL is set
    Given a fake model that fails with "the real endpoint was reached"
    When I run "gg generate" with "GG_EVAL" set to "1"
    Then the exit code is 0
    And stderr does not mention "the real endpoint was reached"
    And the model was not asked

  @cli-test-test-1.17.1
  Scenario: gg reaches the real endpoint when GG_EVAL is not set
    Given a fake model that fails with "the real endpoint was reached"
    When I run "gg generate" with "GG_EVAL" set to ""
    Then the exit code is 1
    And stderr mentions "the real endpoint was reached"

  @cli-test-test-1.18
  Scenario: gg test warns of an eval item whose text ends with " # stubbed", and of no other
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 1. requirements
      - 1.1 lints a spec

      ## 2. evals
      - 2.1 lints a spec with no issues # stubbed
      - 2.2 lints a spec with a typo
      """
    And the eval agent replies to the prompt "lints a spec with no issues" with "no issues"
    And the eval agent replies to the prompt "lints a spec with a typo" with "1 typo"
    And a fake model that grades each eval as:
      | lints a spec with no issues | passed |
      | lints a spec with a typo    | passed |
    When I run "gg test --evals"
    Then the exit code is 0
    And the eval agent was prompted with "lints a spec with no issues"
    And stdout does not mention "# stubbed"
    And stdout, after its progress lines, is:
      """
      suite  result  passed  failed
      evals  passed  2       0

      Warning: stubbed, may not be representative of the real endpoint.

        # evals
        - gg-lint-2.1 lints a spec with no issues

      Test: success. 1 of 1 suites passed, 2 tests passed, 0 failed.
      """

  @cli-test-test-2.3
  Scenario: gg test --evals runs and grades the one eval item of a project with no other setup
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 1. requirements
      - 1.1 lints a spec

      ## 2. evals
      - 2.1 lints a spec with no issues
      """
    And the eval agent replies to the prompt "lints a spec with no issues" with "no issues"
    And a fake model that grades each eval as:
      | lints a spec with no issues | passed |
    When I run "gg test --evals"
    Then the exit code is 0
    And the eval agent was prompted with "lints a spec with no issues"
    And the model was told "no issues"
    And stdout mentions "⏺ evals  gg-lint-2.1 lints a spec with no issues passed"
    And stdout mentions "Test: success. 1 of 1 suites passed, 1 tests passed, 0 failed."

  @cli-test-test-2.5
  Scenario: gg test lists two failing evals with the same number in different spec files by spec name, each with its own reason
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 1. requirements
      - 1.1 lints a spec

      ## 2. evals
      - 2.1 lints a spec with a typo
      """
    And a file "specs/gg/plan/plan.md" containing:
      """
      # plan

      ## 1. requirements
      - 1.1 plans a spec

      ## 2. evals
      - 2.1 plans a spec with no issues
      """
    And the eval agent replies to the prompt "lints a spec with a typo" with "no issues"
    And the eval agent replies to the prompt "plans a spec with no issues" with "nothing planned"
    And a fake model that grades each eval as:
      | lints a spec with a typo    | failed | the reply misses the typo |
      | plans a spec with no issues | failed | the reply plans nothing   |
    When I run "gg test --evals"
    Then the exit code is 1
    And stdout mentions:
      """
        - gg-lint-2.1 lints a spec with a typo
          why: the reply misses the typo
      """
    And stdout mentions:
      """
        - gg-plan-plan-2.1 plans a spec with no issues
          why: the reply plans nothing
      """
    And stdout mentions "Test: failure. 0 of 1 suites passed, 0 tests passed, 2 failed."

  @cli-test-test-2.6
  Scenario: gg test passes an eval whose evidence is past the first 400 characters of what the run wrote
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 1. requirements
      - 1.1 lints a spec

      ## 2. evals
      - 2.1 lints a spec with a typo
      """
    And the eval agent replies to the prompt "lints a spec with a typo" with 500 characters, then "found 1 typo"
    And a fake model that grades an eval passed only when it is told "found 1 typo"
    When I run "gg test --evals"
    Then the exit code is 0
    And the model was told "found 1 typo"
    And stdout mentions "⏺ evals  gg-lint-2.1 lints a spec with a typo passed"
    And stdout mentions "Test: success. 1 of 1 suites passed, 1 tests passed, 0 failed."

  @cli-test-test-1.20
  Scenario: gg test runs an eval on the prompt tests/evals/evals.json gives for its item
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 1. requirements
      - 1.1 lints a spec

      ## 2. evals
      - 2.1 lints a spec with a typo
      """
    And a file "tests/evals/evals.json" containing:
      """
      {"evals": [{"id": 1, "spec": "gg-lint-2.1", "prompt": "lint specs/gg/lint.md and report its typos"}]}
      """
    And the eval agent replies to the prompt "lint specs/gg/lint.md and report its typos" with "1 typo"
    And a fake model that grades each eval as:
      | lints a spec with a typo | passed |
    When I run "gg test --evals"
    Then the exit code is 0
    And the eval agent was prompted with "lint specs/gg/lint.md and report its typos"
    And the eval agent was not prompted with "lints a spec with a typo"
    And stdout mentions "⏺ evals  gg-lint-2.1 lints a spec with a typo passed"
    And stdout mentions "Test: success. 1 of 1 suites passed, 1 tests passed, 0 failed."

  @cli-test-test-1.20
  Scenario: gg test runs an eval tests/evals/evals.json gives no prompt for on the item's text
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 1. requirements
      - 1.1 lints a spec

      ## 2. evals
      - 2.1 lints a spec with a typo
      - 2.2 lints a spec with no issues
      """
    And a file "tests/evals/evals.json" containing:
      """
      {"evals": [{"id": 1, "spec": "gg-lint-2.1", "prompt": "lint specs/gg/lint.md and report its typos"}]}
      """
    And the eval agent replies to the prompt "lint specs/gg/lint.md and report its typos" with "1 typo"
    And the eval agent replies to the prompt "lints a spec with no issues" with "no issues"
    And a fake model that grades each eval as:
      | lints a spec with a typo    | passed |
      | lints a spec with no issues | passed |
    When I run "gg test --evals"
    Then the exit code is 0
    And the eval agent was prompted with "lint specs/gg/lint.md and report its typos"
    And the eval agent was prompted with "lints a spec with no issues"
    And stdout mentions "Test: success. 1 of 1 suites passed, 2 tests passed, 0 failed."

  @cli-test-test-1.20
  Scenario: gg test runs an eval on the item's text when there is no tests/evals/evals.json
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 1. requirements
      - 1.1 lints a spec

      ## 2. evals
      - 2.1 lints a spec with a typo
      """
    And the eval agent replies to the prompt "lints a spec with a typo" with "1 typo"
    And a fake model that grades each eval as:
      | lints a spec with a typo | passed |
    When I run "gg test --evals"
    Then the exit code is 0
    And the eval agent was prompted with "lints a spec with a typo"
    And stdout mentions "Test: success. 1 of 1 suites passed, 1 tests passed, 0 failed."

  @cli-test-test-1.20
  Scenario: gg test does not take an eval's prompt from an evals.json other than tests/evals/evals.json
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 1. requirements
      - 1.1 lints a spec

      ## 2. evals
      - 2.1 lints a spec with a typo
      """
    And a file "src/lint/skill/evals/evals.json" containing:
      """
      {"evals": [{"id": 1, "spec": "gg-lint-2.1", "prompt": "lint specs/gg/lint.md and report its typos"}]}
      """
    And the eval agent replies to the prompt "lints a spec with a typo" with "1 typo"
    And a fake model that grades each eval as:
      | lints a spec with a typo | passed |
    When I run "gg test --evals"
    Then the exit code is 0
    And the eval agent was prompted with "lints a spec with a typo"
    And the eval agent was not prompted with "lint specs/gg/lint.md and report its typos"

  @cli-test-test-1.22
  Scenario: gg test has the grader check the run against the eval's item, not the prompt it was run on
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 1. requirements
      - 1.1 lints a spec

      ## 2. evals
      - 2.1 lints a spec with a typo
      """
    And the project's evals data gives the prompt "lint specs/gg/lint.md" for the item "gg-lint-2.1"
    And the eval agent replies to the prompt "lint specs/gg/lint.md" with "no issues"
    And a fake model that grades each eval as:
      | lints a spec with a typo | failed | the reply misses the typo |
    When I run "gg test --evals"
    Then the exit code is 1
    And the model was told "lints a spec with a typo"
    And the model was told "no issues"
    And stdout mentions:
      """
        - gg-lint-2.1 lints a spec with a typo
          why: the reply misses the typo
      """
    And stdout mentions "Test: failure. 0 of 1 suites passed, 0 tests passed, 1 failed."
