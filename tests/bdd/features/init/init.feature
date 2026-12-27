Feature: gg init

  @init-init-1.1
  Scenario: gg init creates ./specs/specs.md with the content of its template
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And stdout is empty
    And stderr is empty
    And the file "specs/specs.md" is the template "specs/init/specs.md.tpl"

  @init-init-1.1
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
      - 1.8 each eval consumes under 5000 tokens
      - 1.9 skills use progressive disclosure
      """

  @init-init-1.1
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
    And the file "specs/board/board.md" does not exist

  @init-init-1.1
  Scenario: the specs gg init creates are new to the lockfile
    Given a new temporary directory that I navigate into
    When I run "gg init"
    And I run "gg state ls"
    Then the exit code is 0
    And stdout mentions "0 modified, 15 added, 0 unchanged"

  @init-init-1.1 @init-init-1.2
  Scenario: gg init creates only the specs, the board feature and the config
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And the project directory holds only the files:
      | specs/specs.md       |
      | specs/board/board.md |
      | .gg.yaml             |

  @init-init-1.2
  Scenario: gg init scaffolds the board feature where gg scaffold feature board scaffolds it
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And stdout is empty
    And stderr is empty
    When I run "gg scaffold feature board"
    Then the exit code is 1
    And stderr mentions "specs/board/board.md already exists"

  @init-init-1.2
  Scenario: the board feature's spec is a feature spec in the format of the feature template
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And the file "specs/board/board.md" is the feature "board" in the format of the template "specs/scaffold/feature/feature.tpl"

  @init-init-1.2
  Scenario: the board feature's spec is a working example of the simplest possible trello board
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And the file "specs/board/board.md" mentions "trello board"
    And the file "specs/board/board.md" mentions "lists"
    And the file "specs/board/board.md" mentions "cards"
    And the file "specs/board/board.md" does not mention "<does something>"
    And the file "specs/board/board.md" does not mention "checks that x happens"

  @init-init-1.2
  Scenario: the board feature's spec is as few spec lines as possible
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And the file "specs/board/board.md" has at most 3 numbered items

  @init-init-2.1
  Scenario: the evals have an eval initialising a new app in a directory made with mktemp
    Then the eval harness has the eval "init-init-2.1" "initialises a new app (via mktemp) and ensures ./specs/specs.md is created successfully"
    And the eval harness runs "mktemp" with "-d"
    And the eval harness runs gg with the arguments "init"

  @init-init-2.1
  Scenario: the eval of gg init passes with the gg under test
    Then the eval harness's eval "init-init-2.1" passes with the gg under test

  @init-init-2.1
  Scenario: the eval of gg init fails with a gg that does not create the specs
    Then the eval harness's eval "init-init-2.1" fails with a gg that does nothing
