// spec: cli-apply-apply-1.10.13, cli-apply-apply-1.16
import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { tempDir } from "../../tests/unit/helpers";
import { dangling, describe, idOf, leftover, referenced, references, specName } from "./refs";

/** A reference's marker, kept out of this file's text so that its fixtures are not references of gg's own src. */
const SPEC = ["spec", ":"].join("");

const item = (file: string, number: string) => ({ file, number, hash: "" });

test("the id of an item is its spec's path under specs, joined with -, then its number", () => {
  expect(specName("specs/cli/plan/plan.md")).toBe("cli-plan-plan");
  expect(specName("./specs/specs.md")).toBe("specs");
  expect(idOf(item("specs/cli/plan/plan.md", "1.21"))).toBe("cli-plan-plan-1.21");
});

test("a reference names one id or more, comma separated", () => {
  expect(referenced("// spec: cli-plan-plan-1.21")).toEqual(["cli-plan-plan-1.21"]);
  expect(referenced(`/* ${SPEC} a-1, b-c-2.1.3 */ and ${SPEC} d-3`)).toEqual(["a-1", "b-c-2.1.3", "d-3"]);
  expect(referenced("specs: nothing, inspect: a-1, spec: none")).toEqual([]);
});

function project(): string {
  const root = tempDir();
  mkdirSync(join(root, "src/greet"), { recursive: true });
  mkdirSync(join(root, "src/node_modules/x"), { recursive: true });
  writeFileSync(join(root, "src/greet/greet.ts"), `// ${SPEC} greet-1.1, greet-1.2\n// ${SPEC} greet-1.1\n`);
  writeFileSync(join(root, "src/greet/greet.test.ts"), `// ${SPEC} greet-1.2\n`);
  writeFileSync(join(root, "src/node_modules/x/x.ts"), `// ${SPEC} other-1\n`);
  return root;
}

test("references are the ids the files of src name, with the files naming each", () => {
  const root = project();
  symlinkSync(join(root, "nowhere"), join(root, "src/broken"));
  expect(references(root)).toEqual(new Map([["greet-1.1", ["src/greet/greet.ts"]], ["greet-1.2", ["src/greet/greet.test.ts", "src/greet/greet.ts"]]]));
  expect(references(tempDir())).toEqual(new Map());
});

test("a file that cannot be read references nothing", () => {
  const root = project();
  chmodSync(join(root, "src/greet/greet.test.ts"), 0o000);
  expect(references(root).get("greet-1.2")).toEqual(["src/greet/greet.ts"]);
  chmodSync(join(root, "src/greet/greet.test.ts"), 0o644);
});

test("dangling references name items neither in the specs nor removed", () => {
  const root = project();
  const current = [item("specs/greet.md", "1.1")];
  expect(dangling(root, current, [item("specs/greet.md", "1.2")])).toEqual([]);
  const strays = dangling(root, current, []);
  expect(strays).toEqual([{ id: "greet-1.2", files: ["src/greet/greet.test.ts", "src/greet/greet.ts"] }]);
  expect(describe(strays)).toBe("greet-1.2 (src/greet/greet.test.ts, src/greet/greet.ts)");
});

test("leftover references name removed items, unless an item of the specs shares the id", () => {
  const root = project();
  expect(leftover(root, [item("specs/greet.md", "1.1")], [item("specs/greet.md", "1.2")])).toEqual([
    { id: "greet-1.2", files: ["src/greet/greet.test.ts", "src/greet/greet.ts"] },
  ]);
  expect(leftover(root, [item("specs/greet.md", "1.2")], [item("specs/greet.md", "1.2")])).toEqual([]);
});
