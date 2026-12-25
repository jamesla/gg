Feature: gg apply

  Background:
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      """

  @apply-apply-1.1
  Scenario: gg apply is a command of gg
    When I run "gg"
    Then the exit code is 2
    And stderr mentions "apply"

  @apply-apply-1.1
  Scenario: gg apply lints as gg lint --fix does, asking to accept each suggested fix
    Given a fake model that replies in turn:
      | [{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"}] |
      | done                                                                           |
    When I run "gg apply" and press "y"
    Then the exit code is 0
    And I was prompted with "Accept? (y/n)" 1 times
    And the model was asked to follow the skill "lint" with its file "schema.json"
    And the file "specs/a.md" contains:
      """
      # a
      - 1.1 one
      - 1.2 other
      """
    And the lockfile locks the items:
      | specs/a.md | 1.1 |
      | specs/a.md | 1.2 |

  @apply-apply-1.1 @apply-apply-1.2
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

  @apply-apply-1.2
  Scenario: gg apply runs gg generate once lint has completed
    Given a fake model that replies in turn:
      | [] |
      | done |
    When I run "gg apply"
    Then the exit code is 0
    And stderr is empty
    And the model was asked 2 times
    And the model was asked, in its request 2, to follow the skill "generate"
    And stdout mentions "Lint: 0 changed, 0 rejected, 0 previously passing (ignored)."
    And stdout mentions "⏺ done"

  @apply-apply-1.2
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

  @apply-apply-1.2
  Scenario: gg apply does not generate when lint fails
    Given a fake model that fails with "boom"
    When I run "gg apply"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "gg: failed to lint"
    And stderr does not mention "generate"
    And the model was never asked to follow the skill "generate"

  @apply-apply-2.1
  Scenario: the evals have an eval scaffolding a new app with mktemp, adding a feature and applying it
    Then the eval harness has the eval "apply-apply-2.1" "scaffolds a new app (using mktemp), adds a new feature and `gg apply` is successful"
    And the eval harness runs "mktemp" with "-d"
    And the eval harness runs gg with the arguments "init"
    And the eval harness runs gg with the arguments "scaffold feature my-new-feature"
    And the eval harness runs gg with the arguments "apply"

  @apply-apply-2.1
  Scenario: the eval of gg apply passes with the gg under test when its model lints and generates
    Given a fake model that replies in turn:
      | []                                                                                                 |
      | Generate: success. 1 specs generated, 1 files changed, 1 scenarios passed, 0 failed, 1 iterations. |
    Then the eval harness's eval "apply-apply-2.1" passes with the gg under test and the fake model

  @apply-apply-2.1
  Scenario: the eval of gg apply fails when gg apply fails
    Given a fake model that fails with "boom"
    Then the eval harness's eval "apply-apply-2.1" fails with the gg under test and the fake model
