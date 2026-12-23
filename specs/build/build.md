# build

## 1. claude
- 1.1 creates a local claude skill called lint that:
  - 1.1.1 checks specs for contradictions
  - 1.1.2 checks if wording can be simplified
  - 1.1.3 returns pass or fail. if fail then shows a diff of recommended specs change
- 1.2 creates a local claude skill called generate that:
  - 1.2.1 generates bdds from specs
  - 1.2.2 generates src from specs
  - 1.2.3 runs bdds against src and loops until everything is passing
