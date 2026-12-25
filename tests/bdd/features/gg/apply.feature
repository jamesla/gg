Feature: gg apply

  Background:
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      """

  @gg-apply-1.1
  Scenario: gg apply is a command of gg
    When I run "gg"
    Then the exit code is 2
    And stderr mentions "apply"

  @gg-apply-1.1
  Scenario: gg apply lints as gg lint --fix does, asking to accept each suggested fix
    Given a fake model that replies in turn:
      | [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}] |
      | done                                                                           |
    When I run "gg apply" and press "y"
    Then the exit code is 0
    And I was prompted with "Accept? (y/n)" 1 times
    And the model was asked to follow the claude skill "lint" with its file "schema.json"
    And the file "specs/a.md" contains:
      """
      # a
      - 1.1 one
      - 1.2 other
      """
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |

  @gg-apply-1.1 @gg-apply-1.2
  Scenario: gg apply shows the output of gg lint --fix, then that of gg generate
    Given a fake model that replies in turn:
      | [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}]                      |
      | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    When I run "gg apply" and press "y"
    Then the exit code is 0
    And stderr is empty
    And the terminal, with the keys I pressed, shows:
      """

      gg will suggest the following fixes.
      Fix actions are indicated with the following symbols:
        ~ replace
        - delete

        # specs/a.md 1.1 will be replaced
        ~ - 1.1 one thing
          -> - 1.1 one

      Accept? (y/n) y

      Lint: 1 changed, 0 rejected, 0 previously passing (ignored).

      Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations.
      """

  @gg-apply-1.2
  Scenario: gg apply runs gg generate once lint has completed
    Given a fake model that replies in turn:
      | [] |
      | done |
    When I run "gg apply"
    Then the exit code is 0
    And stderr is empty
    And the model was asked 2 times
    And the model was asked, in its request 2, to follow the claude skill "generate"
    And stdout mentions "Lint: 0 changed, 0 rejected, 0 previously passing (ignored)."
    And stdout mentions "⏺ done"

  @gg-apply-1.2
  Scenario: gg apply runs gg generate as it is, which refuses while a rejected fix leaves a spec drifted
    Given a fake model that replies in turn:
      | [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}] |
      | done                                                                           |
    When I run "gg apply" and press "n"
    Then the exit code is 1
    And stdout mentions "Lint: 0 changed, 1 rejected, 0 previously passing (ignored)."
    And stderr mentions "refusing to generate"
    And stderr mentions "Run `gg lint` first"
    And the model was asked 1 time

  @gg-apply-1.2
  Scenario: gg apply does not generate when lint fails
    Given a fake model that fails with "boom"
    When I run "gg apply"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "gg: failed to lint"
    And stderr does not mention "generate"
    And the model was never asked to follow the claude skill "generate"
