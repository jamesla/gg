// The stubs gg answers from when GG_EVAL is set, as `gg test` sets it for each eval it runs:
// gg's agent then thinks with a stubbed model, served on this machine, never with the real
// one, and the stubbed model answers each of gg's skills as simply as it can.
// spec: cli-test-test-1.17.1, cli-apply-apply-1.10.12

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Agent } from "../agent/agent";
import { TESTS_TO_RUN } from "../generate/generate";

/** The variable `gg test` sets for each eval it runs. spec: cli-test-test-1.17 */
export const EVAL_ENV = "GG_EVAL";

/** Whether gg runs in an eval: GG_EVAL is set, to anything but nothing. spec: cli-test-test-1.17.1 */
export function inEval(env: NodeJS.ProcessEnv): boolean {
  return (env[EVAL_ENV] ?? "") !== "";
}

/** What starts the prompt of gg test's grader. */
export const GRADE_INTRO = "Grade an eval";

/**
 * What the stubbed model answers a prompt with: the grader, that the eval passed; the
 * generate skill, its summary of a success; the plan skill, no fixes; anything else, done.
 */
export function stubReply(prompt: string): string {
  if (prompt.startsWith(GRADE_INTRO)) {
    return "passed";
  }
  if (prompt.includes(`\n${TESTS_TO_RUN}\n`)) {
    return "Generate: success. 0 specs generated, 0 files changed, 0 scenarios passed, 0 failed, 0 iterations.";
  }
  return prompt.startsWith("# plan\n") ? "[]" : "done";
}

/** The first prompt of a request of the anthropic messages api. */
export function promptOf(body: string): string {
  const { messages = [] } = JSON.parse(body) as { messages?: { content: unknown }[] };
  const content = messages[0]?.content;
  if (typeof content === "string") {
    return content;
  }
  return Array.isArray(content) ? content.map((block) => (typeof block?.text === "string" ? block.text : "")).join("") : "";
}

/** One event of a streamed reply of the anthropic messages api. */
function sse(data: Record<string, unknown>): string {
  return `event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`;
}

/** The reply `text`, as the anthropic messages api streams it. */
function streamed(text: string): string {
  const usage = { input_tokens: 1, output_tokens: 1 };
  const message = { id: "msg_stub", type: "message", role: "assistant", content: [], model: "stub", stop_reason: null, stop_sequence: null, usage };
  return (
    sse({ type: "message_start", message }) +
    sse({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }) +
    sse({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text } }) +
    sse({ type: "content_block_stop", index: 0 }) +
    sse({ type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage }) +
    sse({ type: "message_stop" })
  );
}

/** Starts the stubbed model: where it listens, and how to stop it. */
async function startStub(): Promise<{ url: string; close: () => void }> {
  const server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(streamed(stubReply(promptOf(body))));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, close: () => (server.closeAllConnections(), server.close()) };
}

/**
 * `agent`, thinking with the stubbed model in place of the one it is given: pi is set up,
 * outside the project, to ask the stubbed model, which is stopped once the agent is done.
 */
export function stubbed(agent: Agent): Agent {
  return async (task, watcher) => {
    const stub = await startStub();
    const agentDir = mkdtempSync(join(tmpdir(), "gg-stub-"));
    const provider = { baseUrl: stub.url, api: "anthropic-messages", apiKey: "stub", models: [{ id: "stub" }] };
    writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: { stub: provider } }));
    try {
      return await agent({ ...task, model: "stub/stub", agentDir }, watcher);
    } finally {
      stub.close();
      rmSync(agentDir, { recursive: true, force: true });
    }
  };
}
