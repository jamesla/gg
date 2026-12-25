Feature: gg state

  Background:
    Given a file "specs/a.md" containing:
      """
      # a
      - 1.1 one thing
      - 1.2 other
      - 1.4 last
      """

  @state-state-1.1
  Scenario: gg state runs without an llm
    Given a fake claude on the PATH
    And a fake model that in turn:
      | says | done |
    When I run "gg state add specs/a.md 1.1"
    Then the exit code is 0
    When I run "gg state ls"
    Then the exit code is 0
    When I run "gg state rm specs/a.md 1.1"
    Then the exit code is 0
    And claude was not run
    And the model was not asked

  @state-state-1.1
  Scenario: gg state groups the commands that manage the state of the specs
    When I run "gg state"
    Then the exit code is 2
    And stdout is empty
    And stderr mentions "add"
    And stderr mentions "ls"
    And stderr mentions "rm"

  @state-state-1.2
  Scenario: gg state keeps the lockfile ./specs.lock
    When I run "gg state add specs/a.md 1.1"
    Then the exit code is 0
    And the lockfile locks the items:
      | specs/a.md | 1.1 |

  @state-state-1.3
  Scenario: the lockfile matches the schema of the template ./schema.json.tpl
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state add specs/a.md 1.2"
    Then the exit code is 0
    And the lockfile matches the schema "specs/state/schema.json.tpl"

  @state-state-1.3
  Scenario: the lockfile still matches the schema when it holds no spec
    When I run "gg state add specs/a.md 1.1"
    And I run "gg state rm specs/a.md 1.1"
    Then the exit code is 0
    And the lockfile matches the schema "specs/state/schema.json.tpl"
    And the file "specs.lock" contains:
      """
      {
        "specs": []
      }
      """
