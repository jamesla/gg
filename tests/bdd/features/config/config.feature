Feature: config

  A gg project is configured in `.gg.yaml`, which `gg init` creates.

  @config-config-1.1
  Scenario: gg init creates the config as .gg.yaml at the project root
    Given a git repository without a .gg.yaml
    When I run "gg init"
    Then the command succeeds
    And the file ".gg.yaml" exists

  @config-config-1.2
  Scenario: .gg.yaml tells a user how to get started
    Given a git repository without a .gg.yaml
    When I run "gg init"
    Then .gg.yaml has comment lines mentioning "gg plan"
    And .gg.yaml has comment lines mentioning "gg apply"

  @config-config-1.3
  Scenario: .gg.yaml has an option for the most tests that may run in parallel
    Given a git repository without a .gg.yaml
    When I run "gg init"
    Then .gg.yaml has the option "parallel"

  @config-config-1.3 @stubbed
  Scenario: gg test runs no more tests in parallel than .gg.yaml allows
    Given a gg project with the spec "specs/demo/demo.md"
    And the file ".gg.yaml" containing:
      """
      parallel: 1
      """
    And the file "tests/evals/evals.json" containing:
      """
      {"evals": [
        {"id": 1, "spec": "demo-demo-2.1", "prompt": "Show that demo says hello when asked, first."},
        {"id": 2, "spec": "demo-demo-2.1", "prompt": "Show that demo says hello when asked, second."},
        {"id": 3, "spec": "demo-demo-2.1", "prompt": "Show that demo says hello when asked, third."}
      ]}
      """
    And the stub model takes 500 milliseconds to reply
    When I run "gg test --evals"
    Then the command succeeds
    And the stub model never had more than 1 request in flight

  @config-config-1.4
  Scenario: each option in .gg.yaml sits directly under a one line comment describing it
    Given a git repository without a .gg.yaml
    When I run "gg init"
    Then every option in .gg.yaml sits directly under a one line comment describing it

  @config-config-1.5
  Scenario: the options in .gg.yaml are separated by a blank line
    Given a git repository without a .gg.yaml
    When I run "gg init"
    Then the options in .gg.yaml are separated by a blank line

  @config-config-3.1
  Scenario: .gg.yaml configures the model
    Given a gg project with the spec "specs/demo/demo.md"
    And the file ".gg.yaml" containing:
      """
      model: anthropic/claude-sonnet-4-6
      """
    When I run "gg state add specs/demo/demo.md 1.1"
    Then the command succeeds
    And the stub model was asked for the model "claude-sonnet-4-6"

  @config-config-3.1
  Scenario: the model defaults to opus
    Given a gg project with the spec "specs/demo/demo.md"
    When I run "gg state add specs/demo/demo.md 1.1"
    Then the command succeeds
    And the stub model was asked for a model containing "opus"

  @config-config-3.2
  Scenario: .gg.yaml configures the thinking level, which defaults to low
    Given a gg project with the spec "specs/demo/demo.md"
    And the file ".gg.yaml" containing:
      """
      thinking: low
      """
    When I run "gg state add specs/demo/demo.md 1.1"
    Then the command succeeds
    And the stub model remembers the thinking settings as "low"
    Given the file ".gg.yaml" containing:
      """
      # gg project config
      """
    When I run "gg state rm specs/demo/demo.md 1.1"
    And I run "gg state add specs/demo/demo.md 1.1"
    Then the command succeeds
    And the thinking settings are the same as "low"
    Given the file ".gg.yaml" containing:
      """
      thinking: high
      """
    When I run "gg state rm specs/demo/demo.md 1.1"
    And I run "gg state add specs/demo/demo.md 1.1"
    Then the command succeeds
    And the thinking settings differ from "low"

  @config-config-3.3
  Scenario: .gg.yaml configures the inference provider, which defaults to anthropic oauth
    Given a git repository without a .gg.yaml
    When I run "gg init"
    Then .gg.yaml documents "provider" with the default "anthropic"

  @config-config-3.4
  Scenario: .gg.yaml configures the most tokens an eval may use, which defaults to 5000
    Given a git repository without a .gg.yaml
    When I run "gg init"
    Then .gg.yaml documents "eval_tokens" with the default "5000"

  @config-config-3.4 @stubbed
  Scenario: gg test fails an eval that uses more than the default 5000 tokens
    Given a gg project with the spec "specs/demo/demo.md"
    And the file "tests/evals/evals.json" containing:
      """
      {"evals": [{"id": 1, "spec": "demo-demo-2.1", "prompt": "Show that demo says hello when asked."}]}
      """
    And the stub model reports 6000 input tokens per request
    When I run "gg test --evals"
    Then the command fails
    And the output has a line matching "^⏺ evals\s+demo-demo-2.1 .* failed"

  @config-config-3.4 @stubbed
  Scenario: gg test lets an eval use as many tokens as .gg.yaml allows
    Given a gg project with the spec "specs/demo/demo.md"
    And the file ".gg.yaml" containing:
      """
      eval_tokens: 100000
      """
    And the file "tests/evals/evals.json" containing:
      """
      {"evals": [{"id": 1, "spec": "demo-demo-2.1", "prompt": "Show that demo says hello when asked."}]}
      """
    And the stub model reports 6000 input tokens per request
    When I run "gg test --evals"
    Then the command succeeds

  @config-config-3.5
  Scenario: .gg.yaml configures the most iterations gg apply reworks failing tests, which defaults to 3
    Given a git repository without a .gg.yaml
    When I run "gg init"
    Then .gg.yaml documents "iterations" with the default "3"

  @config-config-3.5 @stubbed
  Scenario: gg apply stops reworking failing tests after the iterations .gg.yaml allows
    Given a gg project with the spec "specs/demo/demo.md"
    And the items of "specs/demo/demo.md" are planned
    And the file ".gg.yaml" containing:
      """
      iterations: 1
      """
    And the stub model replies "Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations."
    And the file "tests/unit/demo.test.ts" containing:
      """
      // spec: demo-demo-1.1
      import { expect, test } from "bun:test";

      test("demo says hello", () => {
        expect("hello").toBe("goodbye");
      });
      """
    When I run "gg apply"
    Then the command fails
    And the output has a line matching "^Generate: failure\. .* 1 iterations\.$"
