Feature: claude prevent-writes hook

  @claude-prevent-writes-1.1
  Scenario Outline: claude may not write to specs
    Given claude is running <running>
    When claude tries to "<tool>" the file "<file>"
    Then the hook blocks it

    Examples:
      | running              | tool         | file                        |
      | no skill             | Edit         | specs/specs.md              |
      | no skill             | Write        | specs/features/new.md       |
      | no skill             | NotebookEdit | specs/new.ipynb             |
      | no skill             | Edit         | src/../specs/specs.md       |
      | the "lint" skill     | Edit         | specs/specs.md              |
      | the "generate" skill | Edit         | specs/specs.md              |
      | the "generate" skill | Write        | specs/features/new.md       |

  @claude-prevent-writes-1.2
  Scenario Outline: claude may not write to tests/bdd outside the generate skill
    Given claude is running <running>
    When claude tries to "<tool>" the file "<file>"
    Then the hook blocks it

    Examples:
      | running          | tool  | file                               |
      | no skill         | Edit  | tests/bdd/main.rs                  |
      | no skill         | Write | tests/bdd/features/new.feature     |
      | the "lint" skill | Edit  | tests/bdd/features/readme.feature  |

  @claude-prevent-writes-1.2
  Scenario Outline: the generate skill may write to tests/bdd
    Given claude is running <running>
    When claude tries to "<tool>" the file "<file>"
    Then the hook allows it

    Examples:
      | running                                   | tool  | file                           |
      | the "generate" skill                      | Edit  | tests/bdd/main.rs              |
      | the "generate" skill                      | Write | tests/bdd/features/new.feature |
      | the "generate" skill, started by the tool | Edit  | tests/bdd/main.rs              |

  @claude-prevent-writes-1.3
  Scenario Outline: claude may not write to src outside the generate skill
    Given claude is running <running>
    When claude tries to "<tool>" the file "<file>"
    Then the hook blocks it

    Examples:
      | running          | tool  | file              |
      | no skill         | Edit  | src/main.rs       |
      | no skill         | Write | src/new.rs        |
      | no skill         | Edit  | tests/../src/main.rs |
      | the "lint" skill | Edit  | src/main.rs       |

  @claude-prevent-writes-1.3
  Scenario Outline: the generate skill may write to src
    Given claude is running <running>
    When claude tries to "<tool>" the file "<file>"
    Then the hook allows it

    Examples:
      | running                                   | tool  | file        |
      | the "generate" skill                      | Edit  | src/main.rs |
      | the "generate" skill                      | Write | src/new.rs  |
      | the "generate" skill, started by the tool | Write | src/new.rs  |

  @claude-prevent-writes-1.1 @claude-prevent-writes-1.2 @claude-prevent-writes-1.3
  Scenario Outline: claude may write everywhere else
    Given claude is running <running>
    When claude tries to "Edit" the file "<file>"
    Then the hook allows it

    Examples:
      | running              | file              |
      | no skill             | Cargo.toml        |
      | no skill             | tests/other.rs    |
      | no skill             | srcs/main.rs      |
      | the "generate" skill | flake.nix         |
