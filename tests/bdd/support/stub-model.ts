// A stub of the Anthropic Messages API, so the bdds and evals never reach a real model.
// It answers every request with a scripted reply: queued replies first, then the first
// rule whose text the request contains, then the default reply.
//
// Run standalone (`bun tests/bdd/support/stub-model.ts`) to get a stub for an eval: it prints
// the environment to export so gg's agent talks to the stub instead of a real endpoint.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AddressInfo } from "node:net";

export type Reply =
  | { kind: "text"; text: string }
  | { kind: "tool"; name: string; input: Record<string, unknown> };

export interface Recorded {
  body: Record<string, any>;
  text: string;
  prompt: string;
  at: number;
}

export class StubModel {
  private server?: Server;
  readonly requests: Recorded[] = [];
  readonly queue: Reply[] = [];
  readonly rules: { contains: string; reply: Reply }[] = [];
  defaultReply: Reply = { kind: "text", text: "passed" };
  delayMs = 0;
  inputTokens = 1;
  /** When set, each request's model and text is appended to this file. */
  logFile?: string;
  inFlight = 0;
  maxInFlight = 0;
  port = 0;

  async start(): Promise<number> {
    this.server = createServer((req, res) => void this.handle(req, res));
    await new Promise<void>((resolve) => this.server!.listen(0, "127.0.0.1", resolve));
    this.port = (this.server.address() as AddressInfo).port;
    return this.port;
  }

  async stop(): Promise<void> {
    if (!this.server) return;
    this.server.closeAllConnections?.();
    await new Promise<void>((resolve) => this.server!.close(() => resolve()));
  }

  get url(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  /** Writes a pi agent dir that routes the anthropic provider to this stub. */
  writeAgentDir(dir: string): void {
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "models.json"),
      JSON.stringify({ providers: { anthropic: { baseUrl: this.url } } }, null, 2),
    );
  }

  /** Queued tool calls go only to a request that offers that tool, i.e. to an agent. */
  private pick(text: string, body: Record<string, any>): Reply {
    const offered = new Set<string>((body.tools ?? []).map((t: any) => String(t?.name)));
    const next = this.queue[0];
    if (next && (next.kind === "text" || offered.has(next.name))) return this.queue.shift()!;
    const rule = this.rules.find((r) => text.includes(r.contains));
    return rule ? rule.reply : this.defaultReply;
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks).toString("utf8");
    if (!req.url?.includes("/messages")) {
      res.writeHead(404).end("not found");
      return;
    }
    let body: Record<string, any> = {};
    try {
      body = JSON.parse(raw);
    } catch {
      // keep empty
    }
    if (req.url.includes("count_tokens")) {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ input_tokens: this.inputTokens }));
      return;
    }
    const prompt = firstUserText(body);
    const text = [textOf(body.system), ...(body.messages ?? []).map((m: any) => textOf(m.content))].join("\n");
    this.requests.push({ body, text, prompt, at: Date.now() });
    if (this.logFile) appendFileSync(this.logFile, `=== request ${this.requests.length} model=${body.model}\n${text}\n`);
    this.inFlight++;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    try {
      if (this.delayMs > 0) await new Promise((r) => setTimeout(r, this.delayMs));
      const reply = this.pick(text, body);
      if (body.stream) stream(res, body, reply, this.inputTokens);
      else whole(res, body, reply, this.inputTokens);
    } finally {
      this.inFlight--;
    }
  }
}

export function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((block: any) =>
        typeof block?.text === "string"
          ? block.text
          : block?.input
            ? JSON.stringify(block.input)
            : textOf(block?.content),
      )
      .join("\n");
  }
  return "";
}

function firstUserText(body: Record<string, any>): string {
  const first = (body.messages ?? []).find((m: any) => m.role === "user");
  return textOf(first?.content);
}

function blockOf(reply: Reply, id: string): Record<string, unknown> {
  return reply.kind === "text"
    ? { type: "text", text: reply.text }
    : { type: "tool_use", id, name: reply.name, input: reply.input };
}

function usage(inputTokens: number) {
  return { input_tokens: inputTokens, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
}

function whole(res: ServerResponse, body: Record<string, any>, reply: Reply, inputTokens: number): void {
  const id = `toolu_stub_${Date.now()}`;
  res.writeHead(200, { "content-type": "application/json" }).end(
    JSON.stringify({
      id: "msg_stub",
      type: "message",
      role: "assistant",
      model: body.model ?? "stub",
      content: [blockOf(reply, id)],
      stop_reason: reply.kind === "tool" ? "tool_use" : "end_turn",
      stop_sequence: null,
      usage: usage(inputTokens),
    }),
  );
}

function stream(res: ServerResponse, body: Record<string, any>, reply: Reply, inputTokens: number): void {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  send("message_start", {
    type: "message_start",
    message: {
      id: "msg_stub",
      type: "message",
      role: "assistant",
      model: body.model ?? "stub",
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: usage(inputTokens),
    },
  });
  if (reply.kind === "text") {
    send("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
    send("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: reply.text } });
  } else {
    send("content_block_start", {
      type: "content_block_start",
      index: 0,
      content_block: { type: "tool_use", id: `toolu_stub_${Date.now()}`, name: reply.name, input: {} },
    });
    send("content_block_delta", {
      type: "content_block_delta",
      index: 0,
      delta: { type: "input_json_delta", partial_json: JSON.stringify(reply.input) },
    });
  }
  send("content_block_stop", { type: "content_block_stop", index: 0 });
  send("message_delta", {
    type: "message_delta",
    delta: { stop_reason: reply.kind === "tool" ? "tool_use" : "end_turn", stop_sequence: null },
    usage: { output_tokens: 1 },
  });
  send("message_stop", { type: "message_stop" });
  res.end();
}

// Standalone: `bun tests/bdd/support/stub-model.ts [agent-dir] [default reply]`
// Every request is logged to <agent-dir>/requests.log. Set STUB_DELAY_MS and STUB_INPUT_TOKENS to
// slow it down or report more tokens, and STUB_RULES to a JSON list of {"contains", "reply"} to
// answer prompts containing a text with a reply of their own.
if ((import.meta as any).main) {
  const stub = new StubModel();
  const dir = process.argv[2] ?? join(process.cwd(), ".stub-agent");
  if (process.argv[3]) stub.defaultReply = { kind: "text", text: process.argv[3] };
  stub.delayMs = Number(process.env.STUB_DELAY_MS ?? 0) || 0;
  stub.inputTokens = Number(process.env.STUB_INPUT_TOKENS ?? 1) || 1;
  for (const rule of JSON.parse(process.env.STUB_RULES ?? "[]") as { contains: string; reply: string }[]) {
    stub.rules.push({ contains: rule.contains, reply: { kind: "text", text: rule.reply } });
  }
  await stub.start();
  stub.writeAgentDir(dir);
  stub.logFile = join(dir, "requests.log");
  console.log(`export PI_CODING_AGENT_DIR=${dir}`);
  console.log(`export ANTHROPIC_API_KEY=stub-key`);
  console.log(`# stub model listening on ${stub.url}, answering "${(stub.defaultReply as any).text}"; requests go to ${stub.logFile}`);
}
