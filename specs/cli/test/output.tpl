$ gg test

⏺ unit   running
⏺ unit   passed  <n> passed, 0 failed (<n>s)
⏺ bdd    running <n> features
⏺ bdd    tests/bdd/features/gg/plan.feature passed (<n>s)
⏺ bdd    tests/bdd/features/gg/lint.feature failed (<n>s)
⏺ bdd    tests/bdd/features/gg/state.feature failed (<n>s)
⏺ bdd    failed  <n> passed, <n> failed (<n>s)
⏺ evals  running <n> evals
⏺ evals  cli-test-test-1.1 <eval description> passed (<n>s, <n> tokens)
⏺ evals  cli-test-test-2.1 <eval description> failed (<n>s, <n> tokens)
⏺ evals  failed  <n> passed, <n> failed (<n>s)

suite  result  passed  failed
unit   passed  <n>     0
bdd    failed  <n>     <n>
evals  failed  <n>     <n>

  # bdd
  - tests/bdd/features/gg/lint.feature: <scenario name>
  - tests/bdd/features/gg/state.feature: <scenario name>

  # evals
  - cli-test-test-2.1 <eval description>

Warning: stubbed, may not be representative of the real endpoint.

  # bdd
  - tests/bdd/features/gg/plan.feature: <scenario name>

  # evals
  - cli-test-test-1.1 <eval description>

Test: failure. 1 of 3 suites passed, <n> tests passed, <n> failed.
