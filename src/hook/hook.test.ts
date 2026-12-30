import { expect, test } from "bun:test";
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { tempDir } from "../../tests/unit/helpers";
import { agentWrites, bashWrites, GENERATE_PROTECTS, holding, inGenerateSkill, invokesGenerate, PLAN_PROTECTS, planOutput, planRejects, preventWrites, resolve, restore, snapshot, texts } from "./hook";

test("resolve drops dots and symlinks", () => {
  const root = tempDir();
  mkdirSync(join(root, "real"));
  symlinkSync(join(root, "real"), join(root, "link"));
  expect(resolve(join(root, "real/../real/./a.md"))).toBe(join(root, "real/a.md"));
  expect(resolve(join(root, "link/new/a.md"))).toBe(join(root, "real/new/a.md"));
  expect(resolve(join(root, "real"))).toBe(join(root, "real"));
});

test("texts are what was typed", () => {
  expect(texts("hello")).toEqual(["hello"]);
  const blocks = [{ type: "text", text: "one" }, { type: "tool_result", text: "two", content: "three" }, { type: "text" }, "four", null];
  expect(texts(blocks)).toEqual(["one"]);
  expect(texts(null)).toEqual([]);
});

function user(content: unknown) {
  return { type: "user", message: { role: "user", content } };
}

function skillCall(skill: string) {
  const call = { type: "tool_use", name: "Skill", input: { skill } };
  return { type: "assistant", message: { role: "assistant", content: [call] } };
}

test("the generate skill is started by the user or by claude", () => {
  const command = "<command-name>/generate</command-name>";
  expect(invokesGenerate(user(command))).toBe(true);
  expect(invokesGenerate(user([{ type: "text", text: command }]))).toBe(true);
  expect(invokesGenerate(skillCall("generate"))).toBe(true);
  expect(invokesGenerate(user("<command-name>/plan</command-name>"))).toBe(false);
  expect(invokesGenerate(user("please generate"))).toBe(false);
  expect(invokesGenerate(user([{ type: "tool_result", content: command }]))).toBe(false);
  expect(invokesGenerate(skillCall("plan"))).toBe(false);
  expect(invokesGenerate({ type: "assistant", message: { content: "generate" } })).toBe(false);
  expect(invokesGenerate({ type: "system", message: { content: command } })).toBe(false);
  expect(invokesGenerate({})).toBe(false);
});

/** Writes a transcript holding `entries` after lines that are not entries. */
function transcript(entries: unknown[]): string {
  const path = join(tempDir(), "transcript.jsonl");
  writeFileSync(path, `not json\n"generate"\n${entries.map((entry) => `${JSON.stringify(entry)}\n`).join("")}`);
  return path;
}

test("the transcript tells whether the generate skill runs", () => {
  const plain = user("tidy up the generate skill");
  expect(inGenerateSkill(transcript([plain, skillCall("generate")]))).toBe(true);
  expect(inGenerateSkill(transcript([plain, skillCall("plan")]))).toBe(false);
  expect(inGenerateSkill("/nonexistent/transcript.jsonl")).toBe(false);
  expect(inGenerateSkill(undefined)).toBe(false);
});

/** The hook's input when claude is about to write `path`, named by `key`. */
function writeOf(key: string, path: string, transcriptPath?: string): string {
  return JSON.stringify({ tool_input: { [key]: path }, transcript_path: transcriptPath });
}

test("claude may never write to specs", () => {
  const root = tempDir();
  const generating = transcript([skillCall("generate")]);
  const blocked = "specs/ is protected: claude may not write to it";
  expect(preventWrites(writeOf("file_path", "specs/a.md"), root)).toBe(blocked);
  expect(preventWrites(writeOf("notebook_path", "specs/a.ipynb"), root)).toBe(blocked);
  expect(preventWrites(writeOf("file_path", "src/../specs/a.md"), root)).toBe(blocked);
  expect(preventWrites(writeOf("file_path", "specs"), root)).toBe(blocked);
  expect(preventWrites(writeOf("file_path", "specs/a.md", generating), root)).toBe(blocked);
  expect(preventWrites(writeOf("file_path", join(root, "specs/a.md")), root)).toBe(blocked);
});

test("only the generate skill may write to src and the bdds", () => {
  const root = tempDir();
  const generating = transcript([skillCall("generate")]);
  const planning = transcript([skillCall("plan")]);
  for (const [path, dir] of [["src/main.ts", "src"], ["tests/bdd/a.feature", "tests/bdd"]] as const) {
    const blocked = `${dir}/ is protected: only the generate skill may write to it`;
    expect(preventWrites(writeOf("file_path", path), root)).toBe(blocked);
    expect(preventWrites(writeOf("file_path", path, planning), root)).toBe(blocked);
    expect(preventWrites(writeOf("file_path", path, generating), root)).toBeUndefined();
  }
});

test("claude may write everywhere else", () => {
  const root = tempDir();
  for (const path of ["package.json", "srcs/main.ts", "tests/other.ts", "/elsewhere/specs/a.md"]) {
    expect(preventWrites(writeOf("file_path", path), root)).toBeUndefined();
  }
  expect(preventWrites(writeOf("file_path", ""), root)).toBeUndefined();
  expect(preventWrites(writeOf("command", "specs/a.md"), root)).toBeUndefined();
  expect(preventWrites("not json", root)).toBeUndefined();
  expect(preventWrites("1", root)).toBeUndefined();
});

test("the project directory falls back to where claude works", () => {
  const root = tempDir();
  const input = JSON.stringify({ cwd: root, tool_input: { file_path: join(root, "specs/a.md") } });
  expect(preventWrites(input, undefined)).toBeDefined();
  expect(preventWrites(input, "/elsewhere")).toBeUndefined();
  expect(preventWrites(writeOf("file_path", "specs/a.md"), undefined)).toBeDefined();
});

function stopWith(message: string): string {
  return JSON.stringify({ hook_event_name: "Stop", last_assistant_message: message });
}

test("plan output is allowed when it matches the schema", () => {
  expect(planOutput(stopWith("[]"))).toBeUndefined();
  const fixes = '[{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": ""}]';
  expect(planOutput(stopWith(fixes))).toBeUndefined();
  expect(planOutput("{}")).toBeUndefined();
  expect(planOutput("not json")).toBeUndefined();
});

test("plan output is blocked otherwise, and the hook says why", () => {
  const why = planOutput(stopWith("PASS"));
  expect(why).toStartWith("plan output must be only a JSON array matching");
  expect(why).toContain("\n- output is not json: ");
  const invalid = planOutput(stopWith('[1, {"specFile": "specs/a.md", "specNumber": "1"}]'));
  expect(invalid).toEndWith(":\n- output[0] must be of type object\n- output[1] is missing suggestedFix");
  expect(planRejects("PASS")).toBe(why);
  expect(planRejects("[]")).toBeUndefined();
});

test("the pi agent may not write to the specs while it generates", () => {
  const root = tempDir();
  mkdirSync(join(root, "specs"));
  const blocked = "specs/ is protected: the agent may not write to it";
  for (const path of ["specs/a.md", "./specs/new/a.md", "src/../specs/a.md", join(root, "specs/a.md"), "specs"]) {
    expect(agentWrites(root, GENERATE_PROTECTS, "write", { path })).toBe(blocked);
    expect(agentWrites(root, GENERATE_PROTECTS, "edit", { path })).toBe(blocked);
  }
  for (const path of ["specsheet.md", "src/specs/a.md", "README.md"]) {
    expect(agentWrites(root, GENERATE_PROTECTS, "write", { path })).toBeUndefined();
  }
  expect(agentWrites(root, GENERATE_PROTECTS, "read", { path: "specs/a.md" })).toBeUndefined();
  expect(agentWrites(root, GENERATE_PROTECTS, "write", { path: "" })).toBeUndefined();
  expect(agentWrites(root, GENERATE_PROTECTS, "write", { path: 1 })).toBeUndefined();
  expect(agentWrites(root, GENERATE_PROTECTS, "write", undefined)).toBeUndefined();
});

// spec: cli-apply-apply-1.3
test("the pi agent may not write to the specs with its shell either", () => {
  const root = tempDir();
  mkdirSync(join(root, "specs"));
  const blocked = "specs/ is protected: the agent may not write to it";
  const writes = [
    "echo x > specs/a.md",
    "echo x>>specs/a.md",
    "rm -rf specs",
    "cd specs && rm a.md",
    "mv README.md ./specs/b.md",
    `cp a.md '${join(root, "specs")}/a.md'`,
    "sed -i '' 's/a/b/' specs/a.md",
    "printf x | tee specs/a.md",
    "git checkout -- specs",
  ];
  for (const command of writes) {
    expect(bashWrites(root, GENERATE_PROTECTS, command)).toBe(blocked);
    expect(agentWrites(root, GENERATE_PROTECTS, "bash", { command })).toBe(blocked);
  }
  for (const command of ["cat specs/a.md", "grep -rn x specs 2>&1", "echo x > src/a.ts", "rm -rf src/specs", "ls specs | sort"]) {
    expect(agentWrites(root, GENERATE_PROTECTS, "bash", { command })).toBeUndefined();
  }
  expect(agentWrites(root, GENERATE_PROTECTS, "bash", { command: 1 })).toBeUndefined();
  expect(agentWrites(root, GENERATE_PROTECTS, "bash", undefined)).toBeUndefined();
});

test("the pi agent may not write to the specs, src or tests while it plans", () => {
  const root = tempDir();
  for (const dir of ["specs", "src", "test", "tests"]) {
    expect(agentWrites(root, PLAN_PROTECTS, "write", { path: `${dir}/a.ts` })).toBe(`${dir}/ is protected: the agent may not write to it`);
  }
  expect(agentWrites(root, PLAN_PROTECTS, "edit", { path: "README.md" })).toBeUndefined();
});

test("holding names the protected directory that holds a path", () => {
  const root = tempDir();
  expect(holding(root, "src/a.ts", ["specs", "src"])).toBe("src");
  expect(holding(root, "srcs/a.ts", ["specs", "src"])).toBeUndefined();
});

/** A project with the spec `specs/a.md` and the folder `specs/b`, holding `specs/b/c.md`. */
function protectedProject(): string {
  const root = tempDir();
  mkdirSync(join(root, "specs/b"), { recursive: true });
  writeFileSync(join(root, "specs/a.md"), "# a\n");
  writeFileSync(join(root, "specs/b/c.md"), "# c\n");
  return root;
}

/** The files under `root/specs`, by path, with their content and mode. */
function specsOf(root: string): Record<string, string> {
  const found: Record<string, string> = {};
  const walk = (path: string) => {
    for (const name of readdirSync(join(root, path))) {
      const at = `${path}/${name}`;
      const stat = lstatSync(join(root, at));
      found[at] = `${(stat.mode & 0o777).toString(8)} ${stat.isDirectory() ? "dir" : readFileSync(join(root, at), "utf8")}`;
      if (stat.isDirectory()) {
        walk(at);
      }
    }
  };
  walk("specs");
  return found;
}

test("restore leaves the protected directories as they are when nothing was written to them", () => {
  // spec: cli-apply-apply-1.3
  const root = protectedProject();
  const kept = snapshot(root, ["specs", "missing"]);
  expect(restore(root, ["specs", "missing"], kept)).toEqual([]);
});

test("restore reverts whatever was written to the protected directories, however it was written", () => {
  // spec: cli-apply-apply-1.3
  const root = protectedProject();
  const before = specsOf(root);
  const kept = snapshot(root, ["specs"]);
  writeFileSync(join(root, "specs/a.md"), "# changed\n");
  chmodSync(join(root, "specs/a.md"), 0o400);
  writeFileSync(join(root, "specs/added.md"), "# added\n");
  symlinkSync(join(root, "specs/a.md"), join(root, "specs/link.md"));
  rmSync(join(root, "specs/b"), { recursive: true });
  writeFileSync(join(root, "specs/b"), "now a file\n");
  chmodSync(join(root, "specs"), 0o500);
  expect(restore(root, ["specs"], kept)).toEqual(["specs", "specs/a.md", "specs/added.md", "specs/b", "specs/b/c.md", "specs/link.md"]);
  expect(specsOf(root)).toEqual(before);
});

test("restore puts back a protected directory that was removed, or replaced by a file, and removes one that was added", () => {
  // spec: cli-apply-apply-1.3
  const root = protectedProject();
  const before = specsOf(root);
  const kept = snapshot(root, ["specs", "new"]);
  rmSync(join(root, "specs"), { recursive: true });
  writeFileSync(join(root, "specs"), "a file\n");
  mkdirSync(join(root, "new"));
  writeFileSync(join(root, "specs-sibling"), "left alone\n");
  expect(restore(root, ["specs", "new"], kept)).toEqual(["new", "specs", "specs/a.md", "specs/b", "specs/b/c.md"]);
  expect(specsOf(root)).toEqual(before);
  expect(existsSync(join(root, "new"))).toBe(false);
  expect(existsSync(join(root, "specs-sibling"))).toBe(true);
});

test("restore writes back a file whose content changed and one whose mode did, and only those", () => {
  // spec: cli-apply-apply-1.3
  const root = protectedProject();
  const kept = snapshot(root, ["specs"]);
  writeFileSync(join(root, "specs/a.md"), "# a, changed\n");
  chmodSync(join(root, "specs/b/c.md"), 0o600);
  expect(restore(root, ["specs"], kept)).toEqual(["specs/a.md", "specs/b/c.md"]);
  expect(readFileSync(join(root, "specs/a.md"), "utf8")).toBe("# a\n");
});
