Feature: apply

  `gg apply` plans and then generates: it implements the planned specs with an agent,
  driven here by a stub model, and runs the tests until they pass.

  Background:
    Given a gg project with the spec "specs/demo/demo.md"
    And the items of "specs/demo/demo.md" are planned
    And the stub model replies "Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations."

  @cli-apply-apply-1.1 @stubbed
  Scenario: gg apply hands the agent the planned specs from specs.lock
    Given the file "specs/other/other.md" containing:
      """
      # other

      an applied feature

      ## 1. requirements
      - 1.1 says goodbye
      """
    And the items of "specs/other/other.md" are applied
    When I run "gg apply"
    Then the command succeeds
    And a prompt to the stub model contains both "specs/demo/demo.md" and "says hello"

  @cli-apply-apply-1.1.1 @stubbed
  Scenario: gg apply holds the agent to 100% unit test coverage
    When I run "gg apply"
    Then a prompt to the stub model contains both "100%" and "coverage"

  @cli-apply-apply-1.1.2 @stubbed
  Scenario: gg apply holds the agent to twelve-factor app principles
    When I run "gg apply"
    Then a prompt to the stub model contains "twelve-factor"

  @cli-apply-apply-1.1.3 @stubbed
  Scenario: gg apply tells the agent not to implement scripts the human did not ask for
    When I run "gg apply"
    Then a prompt to the stub model contains "script"

  @cli-apply-apply-1.1.4 @stubbed
  Scenario: gg apply tells the agent code lives in ./src
    When I run "gg apply"
    Then a prompt to the stub model contains "./src"

  @cli-apply-apply-1.1.5 @stubbed
  Scenario: gg apply tells the agent to document the system in the readme
    When I run "gg apply"
    Then a prompt to the stub model contains "readme"

  @cli-apply-apply-1.1.6 @stubbed
  Scenario: gg apply tells the agent to implement only the options a feature lists
    When I run "gg apply"
    Then a prompt to the stub model contains "options"

  @cli-apply-apply-1.1.7 @stubbed
  Scenario: gg apply tells the agent each eval stays within the configured token limit
    When I run "gg apply"
    Then a prompt to the stub model contains "token"

  @cli-apply-apply-1.1.8 @stubbed
  Scenario: gg apply tells the agent skills use progressive disclosure
    When I run "gg apply"
    Then a prompt to the stub model contains "progressive disclosure"

  @cli-apply-apply-1.1.9 @stubbed
  Scenario: gg apply tells the agent evals and bdds run against stubbed endpoints
    When I run "gg apply"
    Then a prompt to the stub model contains "stub"

  @cli-apply-apply-1.1.10 @stubbed
  Scenario: gg apply tells the agent to reference spec items by id in comments
    When I run "gg apply"
    Then a prompt to the stub model contains "spec: "

  @cli-apply-apply-1.1.11 @stubbed
  Scenario: gg apply tells the agent tests run only through gg test
    When I run "gg apply"
    Then a prompt to the stub model contains "gg test"

  @cli-apply-apply-1.1.12 @stubbed
  Scenario: gg apply tells the agent tests live in ./tests
    When I run "gg apply"
    Then a prompt to the stub model contains "./tests"

  @cli-apply-apply-1.2 @stubbed
  Scenario: gg apply gives a progress update every interval
    Given the environment variable "GG_PROGRESS_INTERVAL" is "1"
    And the stub model takes 3 seconds to reply
    When I run "gg apply"
    Then the output contains "progress update"
    And the output has a line matching "^>> "

  @cli-apply-apply-1.3 @stubbed
  Scenario: gg apply runs gg test after generating and reworks the code while a test fails
    Given the file "tests/unit/demo.test.ts" containing:
      """
      // spec: demo-demo-1.1
      import { expect, test } from "bun:test";

      test("demo says hello on purpose-failing check", () => {
        expect("hello").toBe("goodbye");
      });
      """
    When I run "gg apply"
    Then the command fails
    And a prompt to the stub model contains "demo says hello on purpose-failing check"
    And gg state ls --all lists "specs/demo/demo.md" "1.1" as planned

  @cli-apply-apply-1.4
  Scenario: gg apply refuses to start while specs are added
    Given the file "specs/new/new.md" containing:
      """
      # new

      a new feature

      ## 1. requirements
      - 1.1 does a new thing
      """
    When I run "gg apply"
    Then the command fails
    And the output contains "specs/new/new.md"
    And the stub model received no request

  @cli-apply-apply-1.4
  Scenario: gg apply refuses to start while specs are modified
    Given the file "specs/demo/demo.md" containing:
      """
      # demo

      a demo feature

      ## 1. requirements
      - 1.1 says hello loudly

      ## 2. evals
      - 2.1 says hello when asked
      """
    When I run "gg apply"
    Then the command fails
    And the output contains "specs/demo/demo.md"
    And the stub model received no request

  @cli-apply-apply-1.5 @stubbed
  Scenario: gg apply outputs only as per ./output.tpl on success
    When I run "gg apply"
    Then the command succeeds
    And every line of the output matches one of:
      | ^$                       |
      | ^\$ gg apply$            |
      | ^⏺ \S                    |
      | ^=+$                     |
      | ^progress update$        |
      | ^>> \S                   |
      | ^Generate: success\. \d+ specs generated, \d+ files changed, \d+ scenarios passed, \d+ failed, \d+ iterations\.$ |
    And the last line of the output matches "^Generate: success\."

  @cli-apply-apply-1.5 @stubbed
  Scenario: gg apply outputs only as per ./failure-output.tpl on failure
    Given the stub model replies "Generate: failure. 1 specs generated, 1 files changed, 0 scenarios passed, 1 failed, 3 iterations."
    When I run "gg apply"
    Then the command fails
    And every line of the output matches one of:
      | ^$                       |
      | ^\$ gg apply$            |
      | ^⏺ \S                    |
      | ^Generate: failure\. \d+ specs generated, \d+ files changed, \d+ scenarios passed, \d+ failed, \d+ iterations\.$ |
      | ^\d+ specs? needs? you before this can pass:$ |
      | ^\d+\. \S                |
      | ^   \S                   |
      | ^Then run `gg plan` and `gg apply`\.$ |
    And the output has a line matching "^Generate: failure\."

  @cli-apply-apply-1.6 @stubbed
  Scenario: gg apply waits for a keypress before exiting
    When I start "gg apply"
    Then the output shows "Generate: success." while gg is still running
    And gg is still running 2 seconds later
    When I press a key
    And I wait for it to exit
    Then the command succeeds

  @cli-apply-apply-1.7 @stubbed
  Scenario: gg apply runs only the tests of specs with planned or removed items
    Given the file "specs/other/other.md" containing:
      """
      # other

      an applied feature

      ## 1. requirements
      - 1.1 says goodbye
      """
    And the items of "specs/other/other.md" are applied
    And the project's bdd steps define passing, failing and marking steps
    And the file "tests/bdd/features/demo/demo.feature" containing:
      ```
      Feature: demo

        @demo-demo-1.1
        Scenario: says hello
          Given I leave the mark "demo"
      ```
    And the file "tests/bdd/features/other/other.feature" containing:
      ```
      Feature: other

        @other-other-1.1
        Scenario: says goodbye
          Given I leave the mark "other"
      ```
    When I run "gg apply"
    Then the command succeeds
    And the file "marks/demo" exists
    And the file "marks/other" does not exist

  @cli-apply-apply-1.8
  Scenario: gg apply stops the agent writing a spec with its write tool
    Given I note the content of "specs/demo/demo.md"
    And the stub model first calls the tool "write" with:
      """
      {"path": "specs/demo/demo.md", "content": "# demo\n\nrewritten by the agent\n"}
      """
    When I run "gg apply"
    Then the file "specs/demo/demo.md" is unchanged

  @cli-apply-apply-1.8
  Scenario: gg apply stops the agent writing a spec with its bash tool
    Given I note the content of "specs/demo/demo.md"
    And the stub model first calls the tool "bash" with:
      """
      {"command": "echo '- 1.2 added by the agent' >> specs/demo/demo.md && touch specs/planted.md"}
      """
    When I run "gg apply"
    Then the file "specs/demo/demo.md" is unchanged
    And the file "specs/planted.md" does not exist

  @cli-apply-apply-1.9 @stubbed
  Scenario: gg apply marks every planned item applied on success
    When I run "gg apply"
    Then the command succeeds
    And gg state ls --all lists every item of "specs/demo/demo.md" as applied

  @cli-apply-apply-1.10 @stubbed
  Scenario: gg apply reports success when the specs are implemented and the tests pass
    Given the file "tests/unit/demo.test.ts" containing:
      """
      // spec: demo-demo-1.1
      import { expect, test } from "bun:test";

      test("demo says hello", () => {
        expect("hello").toBe("hello");
      });
      """
    When I run "gg apply"
    Then the command succeeds
    And the last line of the output matches "^Generate: success\."

  @cli-apply-apply-1.10 @stubbed
  Scenario: gg apply does not report success while a test fails
    Given the file "tests/unit/demo.test.ts" containing:
      """
      // spec: demo-demo-1.1
      import { expect, test } from "bun:test";

      test("demo says hello", () => {
        expect("hello").toBe("goodbye");
      });
      """
    When I run "gg apply"
    Then the command fails
    And the output does not contain "Generate: success."

  @cli-apply-apply-1.11 @stubbed
  Scenario: gg apply removes every removed item from the lockfile on success
    Given the file "specs/demo/demo.md" containing:
      """
      # demo

      a demo feature

      ## 1. requirements
      - 1.1 says hello

      ## 2. evals
      """
    When I run "gg apply"
    Then the command succeeds
    And gg state ls --all does not list "specs/demo/demo.md" "2.1"
    And specs.lock has no entry for "specs/demo/demo.md" "2.1"

  @cli-apply-apply-1.12 @stubbed
  Scenario: gg apply has bdds, evals and step definitions written for planned items that have none
    When I run "gg apply"
    Then a prompt to the stub model contains both "demo-demo-1.1" and "bdd"
    And a prompt to the stub model contains both "demo-demo-2.1" and "eval"

  @cli-apply-apply-1.13
  Scenario: gg apply removes the bdds, evals and step definitions of removed items
    Given the file "specs/demo/demo.md" containing:
      """
      # demo

      a demo feature

      ## 1. requirements
      - 1.1 says hello

      ## 2. evals
      """
    And the project's bdd steps define passing, failing and marking steps
    And the file "tests/bdd/features/demo/demo.feature" containing:
      ```
      Feature: demo

        @demo-demo-1.1
        Scenario: says hello
          Given a step that passes

        @demo-demo-2.1
        Scenario: says hello when asked
          Given a step that passes
      ```
    And the file "tests/evals/evals.json" containing:
      """
      {"evals": [{"id": 1, "spec": "demo-demo-2.1", "prompt": "Show that demo says hello when asked."}]}
      """
    When I run "gg apply"
    Then the file "tests/bdd/features/demo/demo.feature" does not contain "@demo-demo-2.1"
    And the file "tests/bdd/features/demo/demo.feature" contains "@demo-demo-1.1"
    And tests/evals/evals.json has no eval for "demo-demo-2.1"

  @cli-apply-apply-1.14 @stubbed
  Scenario: gg apply has bdds checked against the planned items they may contradict
    Given the project's bdd steps define passing, failing and marking steps
    And the file "tests/bdd/features/demo/demo.feature" containing:
      ```
      Feature: demo

        @demo-demo-1.1
        Scenario: demo greets with goodbye
          Given a step that passes
      ```
    When I run "gg apply"
    Then a prompt to the stub model contains both "demo greets with goodbye" and "says hello"

  @cli-apply-apply-1.15 @stubbed
  Scenario: gg apply regenerates a deleted file rather than restoring it from git
    Given the file "src/hello.ts" containing:
      """
      // spec: demo-demo-1.1
      export const hello = () => "hello, from the old code";
      """
    And the changes are committed
    And the file "src/hello.ts" is deleted
    When I run "gg apply"
    Then the file "src/hello.ts" was not restored from git

  @cli-apply-apply-1.16 @stubbed
  Scenario: gg apply has a bdd that no implementation could pass rewritten without weakening it, then reruns
    Given the project's bdd steps define passing, failing and marking steps
    And the file "tests/bdd/features/demo/demo.feature" containing:
      ```
      Feature: demo

        @demo-demo-1.1
        Scenario: says hello
          Given a step that fails
      ```
    When I run "gg apply"
    Then a prompt to the stub model contains both "says hello" and "weaken"

  @cli-apply-apply-3.1 @cli-apply-apply-3.1.1 @stubbed
  Scenario: gg apply --force starts despite added specs
    Given the file "specs/new/new.md" containing:
      """
      # new

      a new feature

      ## 1. requirements
      - 1.1 does a new thing
      """
    When I run "gg apply --force"
    Then the stub model received a request

  @cli-apply-apply-3.2 @cli-apply-apply-3.2.1 @stubbed
  Scenario: gg apply --verbose logs all output
    Given the stub model first calls the tool "bash" with:
      """
      {"command": "echo verbose-marker-4821"}
      """
    When I run "gg apply --verbose"
    Then the output contains "verbose-marker-4821"

  @cli-apply-apply-3.2.1 @stubbed
  Scenario: gg apply without --verbose does not log the agent's tool output
    Given the stub model first calls the tool "bash" with:
      """
      {"command": "echo verbose-marker-4821"}
      """
    When I run "gg apply"
    Then the output does not contain "verbose-marker-4821"

  @cli-apply-apply-3.3 @cli-apply-apply-3.3.1 @stubbed
  Scenario: gg apply --full-regression-suite runs all tests
    Given the file "specs/other/other.md" containing:
      """
      # other

      an applied feature

      ## 1. requirements
      - 1.1 says goodbye
      """
    And the items of "specs/other/other.md" are applied
    And the project's bdd steps define passing, failing and marking steps
    And the file "tests/bdd/features/demo/demo.feature" containing:
      ```
      Feature: demo

        @demo-demo-1.1
        Scenario: says hello
          Given I leave the mark "demo"
      ```
    And the file "tests/bdd/features/other/other.feature" containing:
      ```
      Feature: other

        @other-other-1.1
        Scenario: says goodbye
          Given I leave the mark "other"
      ```
    When I run "gg apply --full-regression-suite"
    Then the command succeeds
    And the file "marks/demo" exists
    And the file "marks/other" exists
