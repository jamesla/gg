import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { tempDir } from "../../tests/unit/helpers";
import { scaffold, scaffoldContent, scaffoldFile } from "./scaffold";

test("scaffold creates the document of the feature", () => {
  const root = tempDir();
  expect(scaffold(root, "my-feature")).toBeUndefined();
  expect(readFileSync(join(root, scaffoldFile("my-feature")), "utf8")).toBe(scaffoldContent("my-feature"));
  expect(scaffoldContent("my-feature")).toBe(
    "# my-feature\n\nbrief summary of what my-feature does\n\n## 1. requirements\n- 1.1 <does something>\n- 1.2 <does something else>\n\n" +
      "## 2. evals\n- 2.1 checks that x happens\n- 2.2 checks that y happens\n\n## 3. options\n- 3.1 optional flag --force\n",
  );
  expect(scaffold(root, "my-feature")).toBe("specs/my-feature.md already exists");
  expect(scaffold(root, "gg/my_2")).toBeUndefined();
  expect(existsSync(join(root, "specs/gg/my_2.md"))).toBe(true);
});

test("scaffold rejects a name that is not a document under the specs", () => {
  const root = tempDir();
  for (const arg of ["", "../out", "/a", "a/", "a//b", "a b", "a.md"]) {
    expect(scaffold(root, arg)).toContain("is not a name to scaffold: ");
  }
  expect(scaffold(root, "a.b")).toStartWith('"a.b" is not a name to scaffold');
  expect(existsSync(join(root, "specs"))).toBe(false);
});
