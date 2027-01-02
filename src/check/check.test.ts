// spec: cli-state-add-add-1.1, cli-state-add-add-1.1.1, cli-state-add-add-1.1.2, cli-state-add-add-1.3, cli-state-add-add-1.4
import { expect, test } from "bun:test";
import { parseSpec } from "../specs/specs.ts";
import { CHECK_SYSTEM, checkPrompt, parseVerdict } from "./check.ts";

test("the prompt holds the item and the other specs, without the item's own line", () => {
  const content = "# demo\n## 1. r\n- 1.1 says hello\n- 1.2 waves\n";
  const item = parseSpec("specs/demo/demo.md", content)[1]!;
  const prompt = checkPrompt(item, [
    { file: "specs/demo/demo.md", content },
    { file: "specs/other/other.md", content: "# other\n- 1.1 greets\n" },
  ]);
  expect(prompt).toContain("Proposed item 1.1 of specs/demo/demo.md");
  expect(prompt).toContain("says hello");
  expect(prompt).toContain("- 1.2 waves");
  expect(prompt).toContain("greets");
  expect(prompt.split("says hello").length).toBe(2);
  expect(CHECK_SYSTEM).toContain("passed");
});

test("reads verdicts", () => {
  expect(parseVerdict("passed")).toEqual({ ok: true });
  expect(parseVerdict("failed: overlaps with 1.1")).toEqual({ ok: false, reason: "overlaps with 1.1" });
  expect(parseVerdict("Failed")).toEqual({ ok: false, reason: "the item did not pass the check" });
  expect(parseVerdict("failed: two things\nsuggestion: split it")).toEqual({ ok: false, reason: "two things", suggestion: "split it" });
});
