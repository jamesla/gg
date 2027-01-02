Feature: plan

  `gg plan` checks the specs and adds the drifted items to state, with a stub
  model as its agent.

  Background:
    Given a gg project with the spec "specs/demo/demo.md"

  @cli-plan-plan-1.1 @cli-plan-plan-1.1.1
  Scenario: gg plan rejects a spec file that does not match the feature format
    Given the file "specs/broken/broken.md" containing:
      """
      # broken

      no numbered headings here

      - says hello
      """
    When I run "gg plan"
    Then the command fails
    And the output contains "specs/broken/broken.md"
    And gg state ls --all lists "specs/demo/demo.md" "1.1" as added

  @cli-plan-plan-1.1 @cli-plan-plan-1.1.2
  Scenario: gg plan rejects a spec file with misnumbered items
    Given the file "specs/demo/demo.md" containing:
      """
      # demo

      a demo feature

      ## 1. requirements
      - 1.1 says hello
      - 1.3 says goodbye

      ## 2. evals
      - 2.1 says hello when asked
      """
    When I run "gg plan"
    Then the command fails
    And the output contains "specs/demo/demo.md"
    And the output contains "1.3"
    And gg state ls --all lists "specs/demo/demo.md" "1.1" as added

  @cli-plan-plan-1.2 @cli-plan-plan-1.2.1
  Scenario: gg plan adds new spec items to state as planned
    When I run "gg plan"
    Then the command succeeds
    And the output contains "[+] specs/demo/demo.md 1.1 <planned>"
    And gg state ls --all lists every item of "specs/demo/demo.md" as planned

  @cli-plan-plan-1.2 @cli-plan-plan-1.2.1
  Scenario: gg plan plans a modified spec item
    Given the items of "specs/demo/demo.md" are applied
    And the file "specs/demo/demo.md" containing:
      """
      # demo

      a demo feature

      ## 1. requirements
      - 1.1 says hello loudly

      ## 2. evals
      - 2.1 says hello when asked
      """
    When I run "gg plan"
    Then the command succeeds
    And the output contains "[~] specs/demo/demo.md 1.1 <planned>"
    And gg state ls --all lists "specs/demo/demo.md" "1.1" as planned
    And gg state ls --all lists "specs/demo/demo.md" "2.1" as applied

  @cli-plan-plan-1.2
  Scenario: gg plan finds removed spec items and leaves them in the lockfile
    Given the items of "specs/demo/demo.md" are applied
    And the file "specs/demo/demo.md" containing:
      """
      # demo

      a demo feature

      ## 1. requirements
      - 1.1 says hello

      ## 2. evals
      """
    When I run "gg plan"
    Then the command succeeds
    And the output contains "[-] specs/demo/demo.md 2.1 <removed>"
    And gg state ls --all lists "specs/demo/demo.md" "2.1" as removed

  @cli-plan-plan-1.2.1
  Scenario: gg plan has each new item checked as gg state add checks it
    Given the stub model replies to prompts containing "says hello":
      """
      failed: overlaps with an existing spec that already greets
      """
    When I run "gg plan"
    Then the command fails
    And the output contains "overlaps with an existing spec that already greets"
    And gg state ls --all lists "specs/demo/demo.md" "1.1" as added

  @cli-plan-plan-1.3 @stubbed
  Scenario: gg plan keeps its agent from writing specs.lock directly
    Given the stub model first calls the tool "write" with:
      """
      {"path": "specs.lock", "content": "{\"specs\": []}\n"}
      """
    When I run "gg plan"
    Then gg state ls --all lists "specs/demo/demo.md" "1.1" as planned
    And the file "specs.lock" does not contain "{\"specs\": []}"

  @cli-plan-plan-1.4 @stubbed
  Scenario: gg plan outputs only what ./output.tpl shows
    When I run "gg plan"
    Then the command succeeds
    And every line of the output matches one of:
      | ^$                                                                              |
      | ^\$ gg plan$                                                                    |
      | ^>> updating specs$                                                             |
      | ^   \[[+~-]\] \S+ \d+(\.\d+)* <(planned\|removed)>$                             |
      | ^<< \d+ added, \d+ modified, \d+ removed, \d+ rejected, \d+ unchanged$          |
      | ^>> plan: success$                                                              |
    And the output shows ">> updating specs" before ">> plan: success"
    And the last line of the output matches "^>> plan: success$"

  @cli-plan-plan-1.4
  Scenario: gg plan outputs a rejection as ./output.tpl shows
    Given the stub model replies to prompts containing "says hello":
      """
      failed: overlaps with an existing spec that already greets
      """
    When I run "gg plan"
    Then the output has a line matching "^<< \d+ added, \d+ modified, \d+ removed, \d+ rejected, \d+ unchanged$"
    And the last line of the output matches "^>> plan: error$"

  @cli-plan-plan-1.5
  Scenario: gg plan halts when gg state add rejects a spec
    Given the stub model replies to prompts containing "says hello":
      """
      failed: overlaps with an existing spec that already greets
      """
    When I run "gg plan"
    Then the command fails
    And the output does not contain ">> plan: success"
    And the output contains ">> plan: error"

  @cli-plan-plan-1.6 @stubbed
  Scenario: gg plan writes each line of its output as its step starts
    Given the stub model takes 2 seconds to reply
    When I start "gg plan"
    Then the output shows ">> updating specs" while gg is still running
    When I wait for it to exit
    Then the command succeeds

  @cli-plan-plan-1.6 @stubbed
  Scenario: gg plan writes the planned items before it finishes
    When I run "gg plan"
    Then the output shows "<planned>" before ">> plan: success"

  @cli-plan-plan-3.1 @cli-plan-plan-3.1.1 @stubbed
  Scenario: gg plan --verbose logs all output
    Given the stub model first calls the tool "bash" with:
      """
      {"command": "echo verbose-marker-7319"}
      """
    When I run "gg plan --verbose"
    Then the output contains "verbose-marker-7319"

  @cli-plan-plan-3.1 @cli-plan-plan-3.1.1 @stubbed
  Scenario: gg plan without --verbose does not log the agent's output
    Given the stub model first calls the tool "bash" with:
      """
      {"command": "echo verbose-marker-7319"}
      """
    When I run "gg plan"
    Then the output does not contain "verbose-marker-7319"
