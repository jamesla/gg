import { afterAll, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { type Answers, type Model, startModel } from "../../tests/bdd/support/model.ts";
import { tempDir } from "../../tests/unit/helpers";
import { CHECK_RETRIES, instructions, piAgent, resultText, type Task, withEnv } from "./agent";

const models: Model[] = [];
afterAll(() => Promise.all(models.map((model) => model.close())));

/** Runs the pi agent on a prompt against a fake model that answers as `answers` says. */
async function run(answers: Answers, options: { model?: string; apiKey?: string; task?: Partial<Task> } = {}) {
  const model = await startModel(answers);
  models.push(model);
  const [cwd, agentDir] = [tempDir(), tempDir()];
  const fake = { baseUrl: model.url, api: "anthropic-messages", apiKey: options.apiKey ?? "fake", models: [{ id: "fake", reasoning: true }] };
  writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: { fake } }));
  const seen: string[] = [];
  const { failure, output, tokens } = await piAgent(
    { cwd, prompt: "/generate the project", model: options.model ?? "fake/fake", agentDir, protects: ["specs"], ...options.task },
    {
      thinking: () => seen.push("thinking"),
      tool: (name, input) => seen.push(`${name} ${JSON.stringify(input)}`),
      says: (text) => seen.push(`says ${text}`),
      result: (name, text) => seen.push(`result ${name} ${text}`),
    },
  );
  return { failure, output, tokens, seen, cwd, requests: model.requests.map((request) => JSON.parse(request)) };
}

test("the agent works on its prompt with its tools until it is done", async () => {
  const write = { type: "tool" as const, name: "write", input: { path: "a.txt", content: "written\n" } };
  const first = [{ type: "thinking" as const }, { type: "text" as const, text: "one" }, { type: "text" as const, text: "more" }, write];
  const ran = await run({ replies: [first, [{ type: "text", text: "  " }], [{ type: "text", text: "never said" }]] });
  expect(ran.failure).toBeUndefined();
  expect(ran.output).toBe("one\nmore");
  expect(ran.seen).toEqual(["thinking", "says one\nmore", `write ${JSON.stringify(write.input)}`, "result write Successfully wrote to a.txt"]);
  expect(readFileSync(join(ran.cwd, "a.txt"), "utf8")).toBe("written\n");
  expect(ran.requests).toHaveLength(2);
  expect(ran.requests[0].messages[0].content[0].text).toBe("/generate the project");
});

test("the agent fails when its model fails", async () => {
  const ran = await run({ replies: [], error: "the prompt is not valid" });
  expect(ran.failure).toContain("the prompt is not valid");
  expect(ran.seen).toEqual([]);
});

test("the agent fails without a model it knows or the key to it", async () => {
  const unknown = await run({ replies: [] }, { model: "nope/nope" });
  expect(unknown.failure).toBe("the model nope/nope is not one pi knows: name it as <provider>/<id>");
  const locked = await run({ replies: [] }, { apiKey: "$GG_TEST_NO_SUCH_KEY" });
  expect(locked.failure).toBeString();
  expect([...unknown.requests, ...locked.requests]).toEqual([]);
});

test("the agent may not write to the specs", async () => {
  const write = { type: "tool" as const, name: "write", input: { path: "specs/a.md", content: "written\n" } };
  const ran = await run({ replies: [[write]] });
  expect(ran.failure).toBeUndefined();
  expect(existsSync(join(ran.cwd, "specs/a.md"))).toBe(false);
  expect(JSON.stringify(ran.requests[1].messages)).toContain("specs/ is protected: the agent may not write to it");
});

test("the agent may not write where its task protects", async () => {
  const write = { type: "tool" as const, name: "write", input: { path: "src/a.ts", content: "written\n" } };
  const ran = await run({ replies: [[write]] }, { task: { protects: ["specs", "src"] } });
  expect(existsSync(join(ran.cwd, "src/a.ts"))).toBe(false);
  expect(JSON.stringify(ran.requests[1].messages)).toContain("src/ is protected: the agent may not write to it");
});

/** A reply in which the model says `text`. */
function says(text: string) {
  return [{ type: "text" as const, text }];
}

test("the agent is told why its final message is rejected, and answers again", async () => {
  const check = (output: string) => (output === "[]" ? undefined : "answer with []");
  const ran = await run({ replies: [says("PASS"), says("[]"), says("never said")] }, { task: { check } });
  expect(ran.failure).toBeUndefined();
  expect(ran.output).toBe("[]");
  expect(ran.requests).toHaveLength(2);
  expect(JSON.stringify(ran.requests[1].messages)).toContain("answer with []");
});

test("the agent answers again only so many times", async () => {
  const ran = await run({ replies: [says("PASS")] }, { task: { check: () => "answer with []" } });
  expect(ran.output).toBe("done");
  expect(ran.requests).toHaveLength(1 + CHECK_RETRIES);
});

test("the agent is asked how it is getting on as often as its task says, as it works", async () => {
  const runs = (command: string) => [{ type: "tool" as const, name: "bash", input: { command } }];
  const progress = { every: 400, ask: "how is it going?" };
  const ran = await run({ replies: [runs("sleep 0.6"), says(">> going well"), says("never said")] }, { task: { progress } });
  expect(ran.failure).toBeUndefined();
  expect(ran.output).toBe(">> going well");
  expect(ran.requests).toHaveLength(2);
  expect(JSON.stringify(ran.requests[1].messages)).toContain("how is it going?");
});

test("the agent is not asked how it is getting on once it is done", async () => {
  const ran = await run({ replies: [says("done")] }, { task: { progress: { every: 50, ask: "how is it going?" } } });
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(ran.requests).toHaveLength(1);
});

test("the instructions of a skill are its file without the frontmatter", () => {
  expect(instructions("---\nname: a\ndescription: b\n---\n\n# a\n\ndo it\n")).toBe("# a\n\ndo it");
  expect(instructions("# a\n---\nb\n---\n")).toBe("# a\n---\nb\n---");
});

test("the agent thinks as hard as its task says, or as pi is set up to", async () => {
  const reply = { replies: [[{ type: "text" as const, text: "done" }]] };
  expect((await run(reply, { task: { thinking: "off" } })).requests[0].thinking).toEqual({ type: "disabled" });
  expect((await run(reply, { task: { thinking: "low" } })).requests[0].thinking).toMatchObject({ type: "enabled", budget_tokens: 2048 });
  expect((await run(reply)).requests[0].thinking).toMatchObject({ type: "enabled" });
});

test("the agent does not end while what its commands started in the background, such as tests, still runs", async () => {
  const command = "sh -c 'echo $$ > tests.pid; sleep 30' > /dev/null 2>&1 & while [ ! -s tests.pid ]; do sleep 0.05; done";
  const ran = await run({ replies: [[{ type: "tool" as const, name: "bash", input: { command } }], says("done")] });
  expect(ran.failure).toBeUndefined();
  const pid = Number(readFileSync(join(ran.cwd, "tests.pid"), "utf8"));
  expect(() => process.kill(pid, 0)).toThrow();
});

test("whatever the agent writes to where its task reverts, however it writes it, is reverted and it is told", async () => {
  // spec: cli-apply-apply-1.3
  const runs = (command: string) => [{ type: "tool" as const, name: "bash", input: { command } }];
  const ran = await run({ replies: [runs("mkdir specs && cd sp*s && echo sneaked > a.md"), says("done")] }, { task: { protects: [], reverts: ["specs"] } });
  expect(ran.failure).toBeUndefined();
  expect(existsSync(join(ran.cwd, "specs"))).toBe(false);
  expect(JSON.stringify(ran.requests[1].messages)).toContain("gg reverted what this call wrote to specs/, which the agent may not write to: specs");
});

test("what the agent's background commands write to where its task reverts, once it is done, is reverted", async () => {
  // spec: cli-apply-apply-1.3
  const command = "sh -c 'while true; do mkdir -p specs; echo late > specs/late.md; sleep 0.05; done' > /dev/null 2>&1 &";
  const ran = await run({ replies: [[{ type: "tool" as const, name: "bash", input: { command } }], says("done")] }, { task: { reverts: ["specs"] } });
  expect(ran.failure).toBeUndefined();
  expect(existsSync(join(ran.cwd, "specs/late.md"))).toBe(false);
});

// spec: cli-test-test-1.11, cli-test-test-1.15, cli-test-test-1.17
test("the agent's commands run with the variables its task gives, and it counts the tokens its model used", async () => {
  const runs = { type: "tool" as const, name: "bash", input: { command: "echo \"eval is $GG_EVAL\"" } };
  const ran = await run({ replies: [], answer: (body) => (body.includes("tool_result") ? { blocks: says("done"), tokens: 40 } : { blocks: [runs], tokens: 60 }) }, { task: { env: { GG_EVAL: "1" } } });
  expect(ran.failure).toBeUndefined();
  expect(ran.seen).toContain("result bash eval is 1\n");
  expect(ran.tokens).toBe(100);
});

test("the variables a task gives are set over the environment, those given as nothing unset", () => {
  expect(withEnv({ A: "1", B: "2", GG_BIN: "/gg" }, { B: "3", GG_BIN: "" })).toEqual({ A: "1", B: "3" });
  expect(withEnv({ A: "1" })).toEqual({ A: "1" });
});

test("the text of a tool's result is the text of its content", () => {
  expect(resultText({ content: [{ type: "text", text: "a" }, { type: "image" }, { type: "text", text: "b" }] })).toBe("a\nb");
  expect(resultText(undefined)).toBe("");
  expect(resultText({ content: "x" })).toBe("");
});
