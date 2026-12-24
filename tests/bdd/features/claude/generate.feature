Feature: claude generate skill

  @claude-generate-1.1 @claude-generate-1.2
  Scenario: the generate skill generates bdds, then src, from the specs
    Then the project has a claude skill called "generate"
    And the claude skill "generate" has the step "Read the specs" before the step "Generate bdds"
    And the claude skill "generate" has the step "Generate bdds" before the step "Generate src"

  @claude-generate-1.3
  Scenario: the generate skill runs the bdds against src and loops after generating src
    Then the claude skill "generate" has the step "Generate src" before the step "Run and loop"

  @claude-generate-1.4
  Scenario: the generate skill runs make build once the bdds pass
    Then the claude skill "generate" has the step "Run and loop" before the step "Build"
    And the claude skill "generate" mentions "build command: `make build`"

  @claude-generate-2.1
  Scenario: the generate skill ends its output with a summary line
    Then the claude skill "generate" has the step "Build" before the step "Report"
    And the claude skill "generate" mentions "The last line of the report is this summary, with nothing after it:"
    And the claude skill "generate" mentions "Generate: <success|failure>. <n> specs generated, <n> files changed, <n> scenarios passed, <n> failed, <n> iterations."

  @claude-generate-2.2
  Scenario: the summary says success only when every scenario passes and the build succeeds
    Then the claude skill "generate" mentions "the result is `success` only when every scenario passes and `make build` succeeds, otherwise `failure`"

  @claude-generate-2.3
  Scenario: the summary counts each run of the bdds as an iteration
    Then the claude skill "generate" mentions "an iteration is one run of the bdds"

  @claude-generate-2.4
  Scenario: every message before the summary is one plain sentence on a single line
    Then the claude skill "generate" mentions "every message before the summary is one plain sentence on a single line, with no headings, lists or code fences"

  @claude-generate-2.5
  Scenario: the final message is only the summary line
    Then the claude skill "generate" mentions "the final message is only the summary line, not in a code fence"

  @claude-generate-2.6
  Scenario: blockers, spec items not covered and spec suggestions are each their own message
    Then the claude skill "generate" mentions "blockers, spec items not covered and spec suggestions are each their own message"
