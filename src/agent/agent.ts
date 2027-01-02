// A gg agent: a pi coding agent session whose messages, and in verbose mode tool output, gg shows.
// spec: cli-plan-plan-3.1.1, cli-apply-apply-3.2.1
import type { AgentSession } from "@earendil-works/pi-coding-agent";
import type { Config } from "../config/config.ts";
import { createAgent, textOf, tokensOf } from "../model/model.ts";

export interface AgentOptions {
  /** Called with the text of each assistant message. */
  onText?: (text: string) => void;
  /** Called with every line of output in verbose mode: tool calls and their results. */
  onVerbose?: (line: string) => void;
}

export interface Agent {
  /** Sends a prompt and resolves with the text of the last assistant message of the run. */
  prompt(text: string): Promise<string>;
  readonly tokens: number;
  /** The assistant texts and tool results of every run, for grading. */
  readonly transcript: string[];
  dispose(): void;
}

const clip = (text: string, max = 8000) => (text.length > max ? `${text.slice(0, max)}…` : text);

export function wrapSession(session: AgentSession, options: AgentOptions = {}): Agent {
  let tokens = 0;
  let last = "";
  let error: string | undefined;
  const transcript: string[] = [];
  session.subscribe((event: any) => {
    if (event.type === "message_end" && event.message?.role === "assistant") {
      const message = event.message;
      tokens += tokensOf(message.usage);
      if (message.stopReason === "error") error = message.errorMessage ?? "the model failed";
      const text = textOf(message.content).trim();
      if (text !== "") {
        last = text;
        transcript.push(`assistant: ${text}`);
        options.onText?.(text);
      }
    } else if (event.type === "tool_execution_start") {
      transcript.push(`$ ${event.toolName} ${clip(JSON.stringify(event.args ?? {}), 2000)}`);
      options.onVerbose?.(`$ ${event.toolName} ${JSON.stringify(event.args ?? {})}`);
    } else if (event.type === "tool_execution_end") {
      const output = textOf(event.result?.content);
      transcript.push(`${event.toolName}: ${clip(output)}`);
      options.onVerbose?.(output.replace(/\n$/, ""));
    }
  });
  return {
    async prompt(text: string): Promise<string> {
      last = "";
      error = undefined;
      await session.prompt(text);
      if (error !== undefined && last === "") throw new Error(error);
      return last;
    },
    get tokens() {
      return tokens;
    },
    transcript,
    dispose() {
      session.dispose();
    },
  };
}

export async function startAgent(config: Config, cwd: string, options: AgentOptions = {}): Promise<Agent> {
  return wrapSession(await createAgent(config, cwd), options);
}
