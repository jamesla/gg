// A fake of the model gg's agent talks to: an http server speaking the anthropic messages
// api, which answers each request with the next of the replies it was given.

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

/** One thing the model does in a reply: think, say a text or call a tool. */
export type Block =
  | { type: "thinking" }
  | { type: "text"; text: string }
  | { type: "tool"; name: string; input: Record<string, unknown> };

/** A reply, with the tokens the model says it used for it: by default 2. */
export interface Reply {
  blocks: Block[];
  tokens?: number;
}

export interface Model {
  /** Where the model listens. */
  url: string;
  /** The body of each request the model received. */
  requests: string[];
  close(): Promise<void>;
}

function event(data: Record<string, unknown>): string {
  return `event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`;
}

/** A reply as the anthropic messages api streams it, saying it used `tokens` tokens. */
function stream(reply: Block[], n: number, tokens = 2): string {
  const usage = { input_tokens: tokens - 1, output_tokens: 1 };
  const message = { id: `msg_${n}`, type: "message", role: "assistant", content: [], model: "fake", stop_reason: null, stop_sequence: null, usage };
  const blocks = reply.map((block, index) => {
    const [start, delta] = {
      thinking: () => [{ type: "thinking", thinking: "" }, { type: "thinking_delta", thinking: "hmm" }],
      text: () => [{ type: "text", text: "" }, { type: "text_delta", text: (block as { text: string }).text }],
      tool: () => {
        const tool = block as { name: string; input: Record<string, unknown> };
        return [
          { type: "tool_use", id: `toolu_${n}_${index}`, name: tool.name, input: {} },
          { type: "input_json_delta", partial_json: JSON.stringify(tool.input) },
        ];
      },
    }[block.type]();
    return (
      event({ type: "content_block_start", index, content_block: start }) +
      event({ type: "content_block_delta", index, delta }) +
      event({ type: "content_block_stop", index })
    );
  });
  const stop_reason = reply.some((block) => block.type === "tool") ? "tool_use" : "end_turn";
  return (
    event({ type: "message_start", message }) +
    blocks.join("") +
    event({ type: "message_delta", delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 1 } }) +
    event({ type: "message_stop" })
  );
}

/** How a model answers: its replies in turn, or the error it fails every request with. */
export interface Answers {
  replies: Block[][];
  /** The error the model fails every request with, or only its first `failures` requests. */
  error?: string;
  failures?: number;
  /** How many requests the model answers with its replies before it fails with its error. */
  after?: number;
  /** Resolves when the model may give its replies after the first. */
  released?: Promise<void>;
  /** The reply to a request, from its body, in place of the replies in turn: none to give the next of those. */
  answer?: (body: string) => Block[] | Reply | undefined | Promise<Block[] | Reply | undefined>;
}

/** Starts a model that gives its replies in turn, then only says "done". */
export async function startModel(answers: Answers): Promise<Model> {
  const requests: string[] = [];
  const server: Server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", async () => {
      const n = requests.push(body);
      const answered = await answers.answer?.(body);
      const given = answered ?? answers.replies[n - 1] ?? [{ type: "text", text: "done" }];
      const { blocks: reply, tokens } = Array.isArray(given) ? { blocks: given, tokens: undefined } : given;
      const failing = answers.failures === undefined || n <= answers.failures;
      if (answers.error !== undefined && failing && n > (answers.after ?? 0)) {
        const error = { type: "invalid_request_error", message: answers.error };
        response.writeHead(400, { "content-type": "application/json" });
        response.end(JSON.stringify({ type: "error", error }));
        return;
      }
      if (n > 1) {
        await answers.released;
      }
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(stream(reply, n, tokens));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const close = () => new Promise<void>((resolve) => (server.closeAllConnections(), server.close(() => resolve())));
  return { url: `http://127.0.0.1:${port}`, requests, close };
}
