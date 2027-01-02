// spec: specs-1.5, specs-1.7, config-config-3.1, config-config-3.2, config-config-3.3, cli-plan-plan-3.1.1, cli-apply-apply-3.2.1
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULTS, type Config } from "../config/config.ts";

const stubs = "../../" + "tests/bdd/support/stub-model.ts";
let stub: any;
let model: typeof import("./model.ts");
let agent: typeof import("../agent/agent.ts");
const cwd = mkdtempSync(join(tmpdir(), "gg-unit-model-"));
const config = (c: Partial<Config> = {}): Config => ({ ...DEFAULTS, model: "anthropic/claude-haiku-4-5", ...c });

beforeAll(async () => {
  const { StubModel } = await import(stubs);
  stub = new StubModel();
  await stub.start();
  const dir = join(cwd, "agent");
  stub.writeAgentDir(dir);
  process.env.PI_CODING_AGENT_DIR = dir;
  process.env.ANTHROPIC_API_KEY = "stub-key";
  model = await import("./model.ts");
  agent = await import("../agent/agent.ts");
});

afterAll(async () => {
  await stub.stop();
});

test("completes once with the configured model and thinking", async () => {
  expect(await model.complete(config(), "sys", "hi")).toEqual({ text: "passed", tokens: 2 });
  expect(stub.requests.at(-1).body.model).toBe("claude-haiku-4-5");
  await model.complete(config({ thinking: "off" }), "sys", "hi");
  expect(stub.requests.at(-1).body.thinking).toEqual({ type: "disabled" });
});

test("rejects unsupported providers and unknown models", async () => {
  await expect(model.resolveModel(config({ provider: "openai" }))).rejects.toThrow("not supported");
  await expect(model.resolveModel(config({ model: "anthropic/nope" }))).rejects.toThrow("unknown model");
});

test("reads text and tokens", () => {
  expect(model.textOf("x")).toBe("x");
  expect(model.textOf(7)).toBe("");
  expect(model.textOf([{ type: "text", text: "a" }, { type: "toolCall" }, { type: "text", text: "b" }])).toBe("ab");
  expect(model.tokensOf(undefined)).toBe(0);
  expect(model.tokensOf({})).toBe(0);
  expect(model.tokensOf({ input: 1, output: 2, cacheRead: 3, cacheWrite: 4 })).toBe(7);
});

test("runs an agent, showing its messages and, in verbose mode, its tools", async () => {
  const texts: string[] = [];
  const verbose: string[] = [];
  stub.queue.push({ kind: "tool", name: "bash", input: { command: "echo marker-1" } });
  const a = await agent.startAgent(config(), cwd, { onText: (t) => texts.push(t), onVerbose: (l) => verbose.push(l) });
  expect(await a.prompt("go")).toBe("passed");
  expect(texts).toEqual(["passed"]);
  expect(verbose.join("\n")).toContain("marker-1");
  expect(a.tokens).toBeGreaterThan(0);
  expect(a.transcript.join("\n")).toContain("bash: marker-1");
  // spec: cli-test-test-1.1: the grader sees each command beside its output
  expect(a.transcript.join("\n")).toContain("$ bash {\"command\":\"echo marker-1\"}");
  a.dispose();
  const quiet = await agent.startAgent(config(), cwd);
  expect(await quiet.prompt("go")).toBe("passed");
  quiet.dispose();
});

test("fails an agent run the model errors on", async () => {
  const session = { subscribe: (fn: any) => ((session as any).fn = fn), prompt: async () => {
    (session as any).fn({ type: "message_end", message: { role: "assistant", stopReason: "error", errorMessage: "overloaded", content: [] } });
    (session as any).fn({ type: "message_end", message: { role: "user", content: [] } });
    (session as any).fn({ type: "tool_execution_start", toolName: "read" });
    (session as any).fn({ type: "tool_execution_end", toolName: "read", result: { content: [{ type: "text", text: "x".repeat(8100) }] } });
  }, dispose: () => {} } as any;
  const a = agent.wrapSession(session);
  await expect(a.prompt("go")).rejects.toThrow("overloaded");
  expect(a.transcript[0]!.length).toBeLessThan(8100);
  const b = agent.wrapSession({ ...session, prompt: async () => (session as any).fn({ type: "message_end", message: { role: "assistant", stopReason: "error", content: [] } }) });
  await expect(b.prompt("go")).rejects.toThrow("the model failed");
});

test("a completion the model errors on throws", async () => {
  const rt = await model.modelRuntime();
  const original = rt.completeSimple.bind(rt);
  (rt as any).completeSimple = async () => ({ stopReason: "error", errorMessage: "boom", content: [] });
  await expect(model.complete(config(), "s", "p")).rejects.toThrow("boom");
  (rt as any).completeSimple = async () => ({ stopReason: "error", content: [] });
  await expect(model.complete(config(), "s", "p")).rejects.toThrow("the model failed");
  (rt as any).completeSimple = original;
});

test("gives agents only gg's instructions", async () => {
  const loader = model.resourceLoader("/p") as any;
  expect(loader.getSystemPrompt()).toContain("/p");
  expect(loader.getExtensions().extensions).toEqual([]);
  for (const name of ["getSkills", "getPrompts", "getThemes", "getAgentsFiles", "getSystemPromptSource", "getAppendSystemPrompt", "getAppendSystemPromptSources", "extendResources", "reload"]) {
    await loader[name]();
  }
});
