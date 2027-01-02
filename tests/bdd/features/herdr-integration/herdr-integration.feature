Feature: herdr-integration

  gg reports its agent's status to herdr, stubbed here by a `herdr` that records what it is told.

  Background:
    Given a gg project with the spec "specs/demo/demo.md"

  @herdr-integration-herdr-integration-1.1 @stubbed
  Scenario: gg plan shows in the herdr agent pane as working, then idle
    Given herdr runs gg in the pane "pane-7"
    When I run "gg plan"
    Then the command succeeds
    And herdr was told gg is "working" in the pane "pane-7"
    And herdr was last told gg is "idle"

  @herdr-integration-herdr-integration-1.1 @stubbed
  Scenario: gg apply shows in the herdr agent pane as working, then idle
    Given the items of "specs/demo/demo.md" are planned
    And the stub model replies "Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations."
    And herdr runs gg in the pane "pane-7"
    When I run "gg apply"
    Then herdr was told gg is "working" in the pane "pane-7"
    And herdr was last told gg is "idle"

  @herdr-integration-herdr-integration-1.1
  Scenario: gg tells herdr nothing when herdr is not running it
    When I run "gg plan"
    Then herdr was told nothing
