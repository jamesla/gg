Feature: gg init

  @gg-init-1.1
  Scenario: gg init creates the default folder layout
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And stdout is empty
    And stderr is empty
    And the file "specs/specs.md" contains:
      """
      # specs

      ## 1. requirements
      # tech stack
      - 1.1 written in rust
      - 1.2 uses nix flakes for local development and build
      - 1.3 bdds are written in gherkin
      - 1.4 100% unit test coverage
      - 1.5 src follows twelve-factor app principles
      - 1.6 never implements scripts
      - 1.7 skills follow the agentskills.io format, including evals
      - 1.8 each eval consumes under 5000 tokens
      - 1.9 skills use progressive disclosure
      """

  @gg-init-1.1
  Scenario: gg init leaves the specs of a project that is already initialised as they are
    Given a file "specs/specs.md" containing:
      """
      # specs
      - 1.1 mine
      """
    When I run "gg init"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "specs/specs.md already exists"
    And the file "specs/specs.md" contains:
      """
      # specs
      - 1.1 mine
      """

  @gg-init-1.1
  Scenario: the specs gg init creates are new to the lockfile
    Given a new temporary directory that I navigate into
    When I run "gg init"
    And I run "gg state show"
    Then the exit code is 0
    And stdout mentions "0 modified, 10 added, 0 unchanged"

  @gg-init-1.2
  Scenario: gg init copies this project's generate and lint skills
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And the directory "claude/skills/generate" is a copy of the project's claude skill "generate"
    And the directory "claude/skills/lint" is a copy of the project's claude skill "lint"

  @gg-init-1.2
  Scenario: gg init leaves a skill that is already there as it is
    Given a file "claude/skills/lint/SKILL.md" containing:
      """
      mine
      """
    When I run "gg init"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "claude/skills/lint/SKILL.md already exists"
    And the file "claude/skills/lint/SKILL.md" contains:
      """
      mine
      """
