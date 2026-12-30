import { expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Writable } from "node:stream";

import { tempDir } from "../../tests/unit/helpers";
import { options, runBddsOf } from "./cucumber";

/**
 * A project, with no packages, whose step definitions import cucumber, and whose one
 * scenario's step passes or fails. It defines only that step, so that all of it runs.
 */
function bddProject(passes: boolean): string {
  const step = passes ? 'Given("it passes", () => {});' : 'Given("it fails", () => {\n  throw new Error("it fails");\n});';
  const root = tempDir();
  const files: Record<string, string> = {
    "cucumber.json": JSON.stringify({ default: { paths: ["features/*.feature"], import: ["steps.ts"], format: ["summary:summary.txt"] } }),
    "steps.ts": `import { Given } from "@cucumber/cucumber";\n${step}\n`,
    "features/a.feature": `Feature: a\n\n  Scenario: one\n    Given it ${passes ? "passes" : "fails"}\n`,
  };
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

/** A stream that drops what cucumber shows. */
function quiet(): Writable {
  return new Writable({ write: (_chunk, _encoding, done) => done() });
}

test("options reads the formats and the config file the runner is given, as cucumber's command line takes them", () => {
  expect(options(["--format", "message:a", "--config", "c.json", "--format", "progress", "--other", "--format"])).toEqual({
    formats: ["message:a", "progress"],
    config: "c.json",
  });
  expect(options([])).toEqual({ formats: [], config: undefined });
  // spec: cli-test-test-3.5
  expect(options(["--tags", "@a-1.1"])).toEqual({ formats: [], config: undefined, tags: "@a-1.1" });
});

test("runBddsOf runs the project's bdds with its cucumber config, the step definitions importing the cucumber compiled into gg", async () => {
  const root = bddProject(true);
  expect(await runBddsOf(["--format", "message:messages.ndjson"], root, quiet())).toBe(0);
  expect(readFileSync(join(root, "summary.txt"), "utf8")).toContain("1 scenario (1 passed)");
  expect(readFileSync(join(root, "messages.ndjson"), "utf8")).toContain('"testRunFinished"');
});

test("runBddsOf fails when a scenario fails, and takes the config file it is given", async () => {
  const root = bddProject(false);
  writeFileSync(join(root, "other.json"), JSON.stringify({ default: { paths: ["features/*.feature"], import: ["steps.ts"], format: ["summary:other.txt"] } }));
  expect(await runBddsOf(["--config", "other.json"], root, quiet())).toBe(1);
  expect(readFileSync(join(root, "other.txt"), "utf8")).toContain("1 scenario (1 failed)");
});

// spec: cli-test-test-3.5
test("runBddsOf runs only the scenarios the tags it is given name", async () => {
  const root = bddProject(false);
  writeFileSync(join(root, "features/b.feature"), "Feature: b\n\n  @b-1.1\n  Scenario: two\n    Given it fails\n");
  writeFileSync(join(root, "steps.ts"), 'import { Given } from "@cucumber/cucumber";\nGiven("it fails", () => {});\n');
  expect(await runBddsOf(["--tags", "@b-1.1"], root, quiet())).toBe(0);
  expect(readFileSync(join(root, "summary.txt"), "utf8")).toContain("1 scenario (1 passed)");
});
