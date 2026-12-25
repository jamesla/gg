Feature: gg skill

  @gg-skill-1.1
  Scenario: gg skill outputs gg as a skill
    When I run "gg skill"
    Then the exit code is 0
    And stderr is empty
    And stdout is a skill called "gg" in the agentskills.io format
    And stdout mentions "description: spec driven development tool"

  @gg-skill-1.1
  Scenario Outline: the skill tells an llm how to use the command <usage>
    When I run "gg skill"
    Then the exit code is 0
    And stdout mentions "### `<usage>`"

    Examples:
      | usage                                    |
      | gg apply                                 |
      | gg auth                                  |
      | gg generate [--force] [--verbose]        |
      | gg init                                  |
      | gg lint [--fix] [--verbose]              |
      | gg scaffold <arg>                        |
      | gg skill                                 |
      | gg state add <spec-file> <spec-number>   |
      | gg state rm <spec-file> <spec-number>    |
      | gg state show [--all]                    |

  @gg-skill-1.1
  Scenario: the skill says what each command, argument and flag is for
    When I run "gg skill"
    Then stdout mentions "lints the specs that drifted from the lockfile with the lint skill, run by an agent of the pi sdk"
    And stdout mentions "- `<spec-file>`: path of the spec file, relative to the project root"
    And stdout mentions "- `--all`: also shows the unchanged specs"

  @gg-skill-1.1
  Scenario: the skill is of the application as it is now, every command gg lists is in it
    When I run "gg"
    Then every command gg lists is a command of the skill "gg skill" outputs
