Feature: gg init

  @cli-init-init-1.1
  Scenario: gg init creates ./specs/specs.md with the content of its template
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And stdout is empty
    And stderr is empty
    And the file "specs/specs.md" is the template "specs/cli/init/specs.md.tpl"

  @cli-init-init-1.1
  Scenario: gg init creates the specs the template holds
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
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
      - 1.8 each eval stays within the configured token limit
      - 1.9 skills use progressive disclosure
      """

  @cli-init-init-1.1 @cli-init-init-1.3
  Scenario: gg init leaves the specs of a project that already has them as they are, and creates the missing config
    Given a file "specs/specs.md" containing:
      """
      # specs
      - 1.1 mine
      """
    When I run "gg init"
    Then the exit code is 0
    And stdout is empty
    And stderr is empty
    And the file "specs/specs.md" contains:
      """
      # specs
      - 1.1 mine
      """
    And the file "specs/board/board.md" does not exist
    And the file ".gg.yaml" mentions "model:"
    And the project directory holds only the files:
      | specs/specs.md |
      | .gg.yaml       |
      | CLAUDE.md      |

  @cli-init-init-1.3
  Scenario: gg init leaves the config of a project that already has one as it is, and creates the missing specs
    Given a file ".gg.yaml" containing:
      """
      model: mine/mine
      """
    When I run "gg init"
    Then the exit code is 0
    And stdout is empty
    And stderr is empty
    And the file ".gg.yaml" contains:
      """
      model: mine/mine
      """
    And the file "specs/specs.md" is the template "specs/cli/init/specs.md.tpl"
    And the project directory holds only the files:
      | specs/specs.md       |
      | specs/board/board.md |
      | .gg.yaml             |
      | CLAUDE.md            |

  @cli-init-init-1.3
  Scenario: gg init creates nothing in a project that already has every initialisation component
    Given a file ".gg.yaml" containing:
      """
      model: mine/mine
      """
    And a file "specs/specs.md" containing:
      """
      # specs
      - 1.1 mine
      """
    When I run "gg init"
    Then the exit code is 0
    And stdout is empty
    And the file ".gg.yaml" contains:
      """
      model: mine/mine
      """
    And the file "specs/specs.md" contains:
      """
      # specs
      - 1.1 mine
      """
    And the project directory holds only the files:
      | specs/specs.md |
      | .gg.yaml       |
      | CLAUDE.md      |

  @cli-init-init-1.2 @cli-init-init-1.3
  Scenario: gg init scaffolds no board feature in a specs directory that already holds a feature
    Given a file "specs/todo/todo.md" containing:
      """
      # todo
      - 1.1 mine
      """
    When I run "gg init"
    Then the exit code is 0
    And the file "specs/board/board.md" does not exist
    And the file "specs/todo/todo.md" contains:
      """
      # todo
      - 1.1 mine
      """
    And the project directory holds only the files:
      | specs/specs.md     |
      | specs/todo/todo.md |
      | .gg.yaml           |
      | CLAUDE.md          |

  @cli-init-init-1.1
  Scenario: the specs gg init creates are new to the lockfile
    Given a new temporary directory that I navigate into
    When I run "gg init"
    And I run "gg state ls"
    Then the exit code is 0
    And stdout mentions "0 modified, 15 added, 0 planned, 0 removed, 0 applied"

  @cli-init-init-1.1 @cli-init-init-1.2
  Scenario: gg init creates only the specs, the board feature, the config and CLAUDE.md
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And the project directory holds only the files:
      | specs/specs.md       |
      | specs/board/board.md |
      | .gg.yaml             |
      | CLAUDE.md            |

  @cli-init-init-1.2
  Scenario: gg init scaffolds the board feature where gg scaffold feature board scaffolds it
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And stdout is empty
    And stderr is empty
    When I run "gg scaffold feature board"
    Then the exit code is 1
    And stderr mentions "specs/board/board.md already exists"

  @cli-init-init-1.2
  Scenario: the board feature's spec is a feature spec in the format of the feature template
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And the file "specs/board/board.md" is the feature "board" in the format of the template "specs/cli/scaffold/feature/feature.tpl"

  @cli-init-init-1.2
  Scenario: the board feature's spec is a working example of the simplest possible trello board
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And the file "specs/board/board.md" mentions "trello board"
    And the file "specs/board/board.md" mentions "lists"
    And the file "specs/board/board.md" mentions "cards"
    And the file "specs/board/board.md" does not mention "<does something>"
    And the file "specs/board/board.md" does not mention "checks that x happens"

  @cli-init-init-1.2
  Scenario: the board feature's spec is as few spec lines as possible
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And the file "specs/board/board.md" has at most 3 numbered items

  @cli-init-init-2.1
  Scenario: the evals have an eval initialising a new app in a directory made with mktemp
    Then the eval harness has the eval "cli-init-init-2.1" "initialises a new app (via mktemp) and ensures `./specs/specs.md` is created successfully"
    And the eval harness runs "mktemp" with "-d"
    And the eval harness runs gg with the arguments "init"

  @cli-init-init-2.1
  Scenario: the eval of gg init passes with the gg under test
    Then the eval harness's eval "cli-init-init-2.1" passes with the gg under test

  @cli-init-init-2.1
  Scenario: the eval of gg init fails with a gg that does not create the specs
    Then the eval harness's eval "cli-init-init-2.1" fails with a gg that does nothing

  @cli-init-init-2.2
  Scenario: the evals have an eval initialising a new app in a directory made with mktemp and checking its config and CLAUDE.md
    Then the eval harness has the eval "cli-init-init-2.2" "initialises a new app (via mktemp) and ensures `.gg.yaml` and `CLAUDE.md` are created"
    And the eval harness runs "mktemp" with "-d"
    And the eval harness runs gg with the arguments "init"

  @cli-init-init-2.2
  Scenario: the eval of gg init creating the config passes with the gg under test
    Then the eval harness's eval "cli-init-init-2.2" passes with the gg under test

  @cli-init-init-2.2
  Scenario: the eval of gg init creating the config fails with a gg that does not create it
    Then the eval harness's eval "cli-init-init-2.2" fails with a gg that does nothing

  @cli-init-init-1.4
  Scenario: gg init creates ./CLAUDE.md so other agents don't modify source
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And stdout is empty
    And stderr is empty
    And the file "CLAUDE.md" is the template "specs/cli/init/CLAUDE.md"

  @cli-init-init-1.4
  Scenario: the CLAUDE.md gg init creates tells other agents to leave the code to gg
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And the file "CLAUDE.md" mentions "Never edit code or tests directly"
    And the file "CLAUDE.md" mentions "Never write to `./specs` without human confirmation"

  @cli-init-init-1.3 @cli-init-init-1.4
  Scenario: gg init leaves the CLAUDE.md of a project that already has one as it is
    Given a file "CLAUDE.md" containing:
      """
      # mine
      """
    When I run "gg init"
    Then the exit code is 0
    And the file "CLAUDE.md" contains:
      """
      # mine
      """
    And the project directory holds only the files:
      | specs/specs.md       |
      | specs/board/board.md |
      | .gg.yaml             |
      | CLAUDE.md            |

  @cli-init-init-1.5
  Scenario: gg init refuses to run outside a git repository
    Given a new directory outside any git repository that I navigate into
    When I run "gg init"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "not a git repository"
    And the project directory holds no files

  @cli-init-init-1.5
  Scenario: gg init runs in a directory under the root of a git repository
    Given a new temporary directory that I navigate into
    When I run "gg init" in the directory "app"
    Then the exit code is 0
    And the file "app/specs/specs.md" is the template "specs/cli/init/specs.md.tpl"
