Feature: config

  @config-config-1.1
  Scenario: gg init creates the config .gg.yaml at the project root
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And stdout is empty
    And stderr is empty
    And the file ".gg.yaml" mentions "model:"

  @config-config-1.1 @config-config-3.1
  Scenario: gg reads the config .gg.yaml at the project root
    Given a file ".gg.yaml" containing:
      """
      model: nope/nope
      """
    And a fake model that in turn:
      | says | done |
    When I run "gg generate" with "GG_MODEL" set to ""
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "the model nope/nope is not one pi knows"
    And the model was not asked

  @config-config-1.2
  Scenario: gg runs with the config gg init creates, as it is
    Given a new temporary directory that I navigate into
    When I run "gg init"
    And I run "gg state ls"
    Then the exit code is 0
    And stderr is empty

  @config-config-1.3
  Scenario: the config gg init creates sets nothing but the model
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And the file ".gg.yaml" sets only the keys:
      | model |

  @config-config-1.4
  Scenario: the config gg init creates has comments that tell a user how to get started
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And the comments of the file ".gg.yaml" mention "gg auth"
    And the comments of the file ".gg.yaml" mention "gg apply"

  @config-config-1.5
  Scenario: the config sets the most tests that may run in parallel at once
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file ".gg.yaml" containing:
      """
      parallel: 2
      """
    And a file "specs/gg/lint.md" containing:
      """
      # lint

      ## 1. requirements
      - 1.1 lints a spec

      ## 2. evals
      - 2.1 lints spec one
      - 2.2 lints spec two
      - 2.3 lints spec three
      """
    And the eval agent replies to the prompt "lints spec one" with "linted"
    And the eval agent replies to the prompt "lints spec two" with "linted"
    And the eval agent replies to the prompt "lints spec three" with "linted"
    And the eval agent replies to each prompt only once it is running on 3 prompts at once
    And a fake model that grades each eval as:
      | lints spec one   | passed |
      | lints spec two   | passed |
      | lints spec three | passed |
    When I run "gg test --evals"
    Then the exit code is 1
    And stdout mentions "Test: failure. 0 of 1 suites passed, 1 tests passed, 2 failed."

  @config-config-1.5
  Scenario: the config gg init creates tells a user how to configure the most tests that may run in parallel
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And the comments of the file ".gg.yaml" mention "parallel:"

  @config-config-2.1
  Scenario: the evals have an eval checking the config is there and its values are read in
    Then the eval harness has the eval "config-config-2.1" "checks the config is there and the values are being read in"

  @config-config-2.1
  Scenario: the eval of the config passes with the gg under test
    Then the eval harness's eval "config-config-2.1" passes with the gg under test

  @config-config-2.1
  Scenario: the eval of the config fails with a gg that does nothing
    Then the eval harness's eval "config-config-2.1" fails with a gg that does nothing

  @config-config-3.1
  Scenario: the model of the config is the one gg's agent thinks with
    Given a file ".gg.yaml" containing:
      """
      model: fake/fake
      """
    And a fake model that in turn:
      | says | done |
    When I run "gg generate" with "GG_MODEL" set to ""
    Then the exit code is 0
    And stdout is "⏺ done"
    And the model was asked 1 time

  @config-config-3.1
  Scenario: the model of the environment wins over the model of the config
    Given a file ".gg.yaml" containing:
      """
      model: fake/fake
      """
    And a fake model that in turn:
      | says | done |
    When I run "gg generate" with "GG_MODEL" set to "nope/nope"
    Then the exit code is 1
    And stderr mentions "the model nope/nope is not one pi knows"
    And the model was not asked

  @config-config-3.2
  Scenario: the thinking level of the config is how hard gg's agent thinks
    Given a file ".gg.yaml" containing:
      """
      thinking: low
      """
    And a fake model that in turn:
      | says | done |
    When I run "gg generate"
    Then the exit code is 0
    And stdout is "⏺ done"
    And the model was asked to think with a budget of 2048 tokens

  @config-config-3.2
  Scenario: the thinking level of the config can turn the thinking of gg's agent off
    Given a file ".gg.yaml" containing:
      """
      thinking: off
      """
    And a fake model that in turn:
      | says | done |
    When I run "gg generate"
    Then the exit code is 0
    And the model was asked not to think

  @config-config-3.2
  Scenario: gg plan thinks as hard as the config says
    Given a file ".gg.yaml" containing:
      """
      thinking: off
      """
    And a fake model whose plan output is:
      """
      []
      """
    When I run "gg plan"
    Then the exit code is 0
    And the model was asked not to think

  @config-config-3.2
  Scenario: gg refuses a thinking level that is not one pi knows
    Given a file ".gg.yaml" containing:
      """
      thinking: very
      """
    And a fake model that in turn:
      | says | done |
    When I run "gg generate"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "thinking is not one of off, minimal, low, medium, high, xhigh, max"
    And the model was not asked

  @config-config-3.2
  Scenario: the config gg init creates tells a user how to configure the thinking level
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And the comments of the file ".gg.yaml" mention "thinking:"

  @config-config-3.3
  Scenario: the inference provider of the config is anthropic, which gg auth signs in to
    Given a file ".gg.yaml" containing:
      """
      provider: anthropic
      """
    And a new directory for pi's credentials
    When I run "gg auth"
    Then the exit code is 1
    And stdout mentions "Sign in to Anthropic (Claude Pro/Max):"
    And stderr is "gg: failed to authenticate: nothing was entered"

  @config-config-3.3
  Scenario Outline: gg <command> refuses an inference provider it does not support
    Given a file ".gg.yaml" containing:
      """
      provider: openai
      """
    And a new directory for pi's credentials
    And a fake model that in turn:
      | says | done |
    When I run "gg <command>"
    Then the exit code is 1
    And stdout is empty
    And stderr mentions "the inference provider openai is not supported: only anthropic (oauth) is"
    And no credentials are stored
    And the model was not asked

    Examples:
      | command  |
      | auth     |
      | generate |
      | plan     |

  @config-config-3.3
  Scenario: the config gg init creates tells a user how to configure the inference provider
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And the comments of the file ".gg.yaml" mention "provider: anthropic"

  @config-config-3.4
  Scenario: an eval may use up to 5000 tokens when the config sets no limit
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file "specs/gg/greet.md" containing:
      """
      # greet

      ## 1. requirements
      - 1.1 greets by name

      ## 2. evals
      - 2.1 greet Ann
      - 2.2 greet Bob
      """
    And the eval agent replies to the prompt "greet Ann" with "Hello Ann", using 4999 tokens
    And the eval agent replies to the prompt "greet Bob" with "Hello Bob", using 5001 tokens
    And a fake model that grades each eval as:
      | greet Ann | passed |
      | greet Bob | passed |
    When I run "gg test --evals"
    Then the exit code is 1
    And stdout mentions "gg-greet-2.1 greet Ann passed"
    And stdout mentions "gg-greet-2.2 greet Bob failed"
    And stdout mentions "5001 tokens"

  @config-config-3.4
  Scenario: the config sets the most tokens an eval may use
    Given a project whose suites hold:
      | unit | adds numbers | passes |
    And a file ".gg.yaml" containing:
      """
      eval_tokens: 20000
      """
    And a file "specs/gg/greet.md" containing:
      """
      # greet

      ## 1. requirements
      - 1.1 greets by name

      ## 2. evals
      - 2.1 greet Ann
      - 2.2 greet Bob
      """
    And the eval agent replies to the prompt "greet Ann" with "Hello Ann", using 19999 tokens
    And the eval agent replies to the prompt "greet Bob" with "Hello Bob", using 20001 tokens
    And a fake model that grades each eval as:
      | greet Ann | passed |
      | greet Bob | passed |
    When I run "gg test --evals"
    Then the exit code is 1
    And stdout mentions "gg-greet-2.1 greet Ann passed"
    And stdout mentions "gg-greet-2.2 greet Bob failed"
    And stdout mentions "20001 tokens"

  @config-config-3.4
  Scenario: the config gg init creates tells a user how to configure the most tokens an eval may use
    Given a new temporary directory that I navigate into
    When I run "gg init"
    Then the exit code is 0
    And the comments of the file ".gg.yaml" mention "eval_tokens:"
