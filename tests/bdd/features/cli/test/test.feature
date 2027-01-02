Feature: test

  `gg test` runs a project's unit tests, bdds and evals, with a stub model grading the evals.

  Background:
    Given a gg project with the spec "specs/demo/demo.md"
    And the project's bdd steps define passing, failing and marking steps
    And the file "tests/unit/demo.test.ts" containing:
      """
      // spec: demo-demo-1.1
      import { expect, test } from "bun:test";

      test("demo says hello", () => {
        expect("hello").toBe("hello");
      });
      """
    And the file "tests/bdd/features/demo/demo.feature" containing:
      ```
      Feature: demo

        @demo-demo-1.1
        Scenario: says hello
          Given I leave the mark "bdd"
      ```
    And the file "tests/evals/evals.json" containing:
      """
      {"evals": [{"id": 1, "spec": "demo-demo-2.1", "prompt": "Show that demo says hello when asked."}]}
      """

  @cli-test-test-1.1 @stubbed
  Scenario: gg test runs the bdds, unit tests and evals
    When I run "gg test"
    Then the command succeeds
    And the output has a line matching "^⏺ unit\s+passed\s+1 passed, 0 failed"
    And the output has a line matching "^⏺ bdd\s+passed\s+1 passed, 0 failed"
    And the output has a line matching "^⏺ evals\s+demo-demo-2.1 .*passed"
    And the file "marks/bdd" exists
    And a prompt to the stub model contains "Show that demo says hello when asked."

  @cli-test-test-1.2
  Scenario: gg test runs the unit tests and bdds of a project with no test runner installed
    Given no test runner is installed
    When I run "gg test --unit --bdd"
    Then the command succeeds
    And the output has a line matching "^⏺ unit\s+passed"
    And the output has a line matching "^⏺ bdd\s+passed"
    And the file "package.json" does not exist
    And the file "node_modules" does not exist

  @cli-test-test-1.3 @stubbed
  Scenario: gg test runs tests in parallel
    Given the file "tests/evals/evals.json" containing:
      """
      {"evals": [
        {"id": 1, "spec": "demo-demo-2.1", "prompt": "Show that demo says hello when asked, first."},
        {"id": 2, "spec": "demo-demo-2.1", "prompt": "Show that demo says hello when asked, second."},
        {"id": 3, "spec": "demo-demo-2.1", "prompt": "Show that demo says hello when asked, third."}
      ]}
      """
    And the stub model takes 1 second to reply
    When I run "gg test --evals"
    Then the command succeeds
    And the stub model had more than 1 request in flight at once

  @cli-test-test-1.4 @stubbed
  Scenario: gg test outputs a passing run as per ./output.tpl
    When I run "gg test"
    Then the command succeeds
    And the output shows "⏺ unit   running" before "⏺ bdd    running 1 features"
    And the output shows "⏺ bdd    running 1 features" before "⏺ evals  running 1 evals"
    And the output has a line matching "^⏺ bdd\s+tests/bdd/features/demo/demo.feature passed \(\d+(\.\d+)?s\)$"
    And the output has a line matching "^⏺ evals\s+demo-demo-2.1 .* passed \(\d+(\.\d+)?s, \d+ tokens\)$"
    And the output has a line matching "^suite\s+result\s+passed\s+failed$"
    And the output has a line matching "^unit\s+passed\s+1\s+0$"
    And the output has a line matching "^bdd\s+passed\s+1\s+0$"
    And the output has a line matching "^evals\s+passed\s+1\s+0$"
    And the last line of the output matches "^Test: success\. 3 of 3 suites passed, 3 tests passed, 0 failed\.$"

  @cli-test-test-1.4 @stubbed
  Scenario: gg test outputs a failing run as per ./output.tpl
    Given the file "tests/unit/broken.test.ts" containing:
      """
      // spec: demo-demo-1.1
      import { expect, test } from "bun:test";

      test("demo says goodbye", () => {
        expect("hello").toBe("goodbye");
      });
      """
    And the file "tests/bdd/features/demo/demo.feature" containing:
      ```
      Feature: demo

        @demo-demo-1.1
        Scenario: says hello
          Given a step that fails
      ```
    And the stub model replies "failed: demo never said hello"
    When I run "gg test"
    Then the command fails
    And the output has a line matching "^⏺ unit\s+failed\s+1 passed, 1 failed"
    And the output has a line matching "^  ⎿ demo says goodbye"
    And the output has a line matching "^⏺ bdd\s+tests/bdd/features/demo/demo.feature failed \(\d+(\.\d+)?s\)$"
    And the output has a line matching "^  ⎿ says hello$"
    And the output has a line matching "^⏺ evals\s+demo-demo-2.1 .* failed \(\d+(\.\d+)?s, \d+ tokens\)$"
    And the output has a line matching "^unit\s+failed\s+1\s+1$"
    And the output contains "  # unit"
    And the output contains "  - tests/bdd/features/demo/demo.feature: says hello"
    And the output contains "  # evals"
    And the output has a line matching "^    why: "
    And the last line of the output matches "^Test: failure\. 0 of 3 suites passed, 1 tests passed, 3 failed\.$"

  @cli-test-test-1.4
  Scenario: gg test warns which bdds ran against stubbed endpoints
    Given the file "tests/bdd/features/demo/demo.feature" containing:
      ```
      Feature: demo

        @demo-demo-1.1 @stubbed
        Scenario: says hello to the stubbed endpoint
          Given a step that passes

        @demo-demo-1.1
        Scenario: says hello for real
          Given a step that passes
      ```
    When I run "gg test --bdd"
    Then the command succeeds
    And the output contains "Warning: stubbed, may not be representative of the real endpoint."
    And the output contains "  - tests/bdd/features/demo/demo.feature: says hello to the stubbed endpoint"
    And the output does not contain "  - tests/bdd/features/demo/demo.feature: says hello for real"

  @cli-test-test-3.1
  Scenario: gg test --evals runs only evals
    When I run "gg test --evals"
    Then the command succeeds
    And the output contains "⏺ evals"
    And the output does not contain "⏺ unit"
    And the output does not contain "⏺ bdd"
    And the file "marks/bdd" does not exist

  @cli-test-test-3.2
  Scenario: gg test --bdd runs only bdds
    When I run "gg test --bdd"
    Then the command succeeds
    And the output contains "⏺ bdd"
    And the output does not contain "⏺ unit"
    And the output does not contain "⏺ evals"
    And the stub model received no request
    And the file "marks/bdd" exists

  @cli-test-test-3.3
  Scenario: gg test --spec runs only the tests of a single spec item
    Given the file "tests/bdd/features/demo/demo.feature" containing:
      ```
      Feature: demo

        @demo-demo-1.1
        Scenario: says hello
          Given I leave the mark "hello"

        @demo-demo-2.1
        Scenario: says hello when asked
          Given I leave the mark "asked"
      ```
    When I run "gg test --bdd --spec demo-demo-1.1"
    Then the command succeeds
    And the file "marks/hello" exists
    And the file "marks/asked" does not exist

  @cli-test-test-3.3 @stubbed
  Scenario: gg test --spec runs only the eval of a single spec item
    Given the file "tests/evals/evals.json" containing:
      """
      {"evals": [
        {"id": 1, "spec": "demo-demo-2.1", "prompt": "Show that demo says hello when asked."},
        {"id": 2, "spec": "demo-demo-2.2", "prompt": "Show that demo says goodbye when asked."}
      ]}
      """
    When I run "gg test --evals --spec demo-demo-2.1"
    Then the command succeeds
    And a prompt to the stub model contains "Show that demo says hello when asked."
    And no prompt to the stub model contains "Show that demo says goodbye when asked."

  @cli-test-test-3.4
  Scenario: gg test --unit runs only unit tests
    When I run "gg test --unit"
    Then the command succeeds
    And the output contains "⏺ unit"
    And the output does not contain "⏺ bdd"
    And the output does not contain "⏺ evals"
    And the stub model received no request
    And the file "marks/bdd" does not exist
