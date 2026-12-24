# generate

creates a project-level claude skill called generate

## 1. requirements
- 1.1 generates bdds from specs
- 1.2 generates src from specs
- 1.3 runs bdds against src and loops until all pass
- 1.4 runs `make build`

## 2. output
- 2.1 the last line is a summary in the following format:
```
Generate: <success|failure>. <n> specs generated, <n> files changed, <n> scenarios passed, <n> failed, <n> iterations.
```
- 2.2 the result is `success` only when every scenario passes and `make build` succeeds, otherwise `failure`
- 2.3 an iteration is one run of the bdds
- 2.4 every message before the summary is one plain sentence on a single line, with no headings, lists or code fences
- 2.5 the final message is only the summary line, not in a code fence
- 2.6 blockers, spec items not covered and spec suggestions are each their own message
