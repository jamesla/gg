Feature: gg auth

  @gg-auth-1.1
  Scenario: gg auth is a command of gg
    When I run "gg"
    Then the exit code is 2
    And stderr mentions "auth"

  @gg-auth-1.1
  Scenario: gg auth signs in to an anthropic subscription plan
    Given a new directory for pi's credentials
    When I start "gg auth"
    Then stdout shows "Sign in to Anthropic (Claude Pro/Max):" and then "paste the authorization code"
    And stdout mentions "https://claude.ai/oauth/authorize?"

  @gg-auth-1.1
  Scenario: gg auth fails when no authorization code is entered
    Given a new directory for pi's credentials
    When I run "gg auth"
    Then the exit code is 1
    And stdout mentions "https://claude.ai/oauth/authorize?"
    And stderr is "gg: failed to authenticate: nothing was entered"
    And no credentials are stored

  @gg-auth-1.1
  Scenario: gg auth refuses an authorization code that is not of this sign in
    Given a new directory for pi's credentials
    When I start "gg auth"
    Then stdout shows "https://claude.ai/oauth/authorize?" and then "here:"
    When I enter "a-code#the-state-of-another-sign-in"
    Then gg finishes with exit code 1
    And stderr mentions "gg: failed to authenticate"
    And stderr mentions "OAuth state mismatch"
    And no credentials are stored

  @gg-auth-1.2
  Scenario: gg auth keeps pi's credentials file readable and writable by its owner only
    Given a credentials file of pi that everyone can read
    When I start "gg auth"
    Then stdout shows "https://claude.ai/oauth/authorize?" and then "here:"
    And only its owner can read or write pi's credentials file

  @gg-auth-1.2
  Scenario: gg auth stores nothing in the project
    Given a new directory for pi's credentials
    And a new temporary directory that I navigate into
    When I run "gg auth"
    Then the exit code is 1
    And stderr is "gg: failed to authenticate: nothing was entered"
    And the project directory is empty
