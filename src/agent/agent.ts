// The agent gg runs its skills with: a coding agent of the pi sdk, run on one prompt in
// the project directory until it is done.

import { join } from "node:path";

import {
  createAgentSession,
  createBashToolDefinition,
  DefaultResourceLoader,
  getAgentDir,
  ModelRuntime,
  SessionManager,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";

import type { Thinking } from "../config/config";
import { agentWrites, restore, snapshot } from "../hook/hook";
import { reason } from "../state/lock";
import { Shells } from "./shells";

/** The tools the agent works with. */
const TOOLS = ["read", "bash", "edit", "write", "grep", "find", "ls"];

/** What the agent is told to do, and where. */
export interface Task {
  /** The project directory the agent works in. */
  cwd: string;
  /** What the agent is asked. */
  prompt: string;
  /** The model the agent thinks with, as `<provider>/<id>`. Without it, the one pi is set up with. */
  model: string | undefined;
  /** How hard the agent thinks. Without it, as pi is set up to. */
  thinking?: Thinking;
  /** The directory holding pi's settings, models and credentials. Without it, pi's own. */
  agentDir: string | undefined;
  /** The project directories the agent may not write to. */
  protects: string[];
  /**
   * The project directories whatever the agent writes to is reverted, however it writes it:
   * after each of its tool calls, telling it, and once it is done.
   */
  reverts?: string[];
  /**
   * The hook the agent's final message has to pass: returns why it is rejected, if it is.
   * The agent is told why and answers again, up to `CHECK_RETRIES` times.
   */
  check?: (output: string) => string | undefined;
  /** Asks the agent, every so often while it works, to say how it is getting on. */
  progress?: Progress;
}

/** How often, in milliseconds, the agent is asked how it is getting on, and what it is asked. */
export interface Progress {
  every: number;
  ask: string;
}

/** How many times the agent is asked to answer again when its final message is rejected. */
export const CHECK_RETRIES = 3;

/** How the agent's run ended: why it failed, if it did, and its final message. */
export interface Done {
  failure: string | undefined;
  /** The last thing the agent said. */
  output: string;
}

/** What the agent does while it works, as it happens. */
export interface Watcher {
  /** The agent started thinking. */
  thinking(): void;
  /** The agent called the tool `name` with `input`. */
  tool(name: string, input: unknown): void;
  /** The agent said `text`: one whole message. */
  says(text: string): void;
}

/** The instructions of a skill: its file without the frontmatter that names and describes it. */
export function instructions(skill: string): string {
  return skill.replace(/^---\n[\s\S]*?\n---\n/, "").trim();
}

/** Runs an agent on a task. */
export type Agent = (task: Task, watcher: Watcher) => Promise<Done>;

/** Runs a pi agent on `task` until it is done, telling `watcher` what it does. */
export const piAgent: Agent = async (task, watcher) => {
  let output = "";
  const failure = await run(task, {
    ...watcher,
    says: (text) => {
      output = text;
      watcher.says(text);
    },
  }, () => output);
  return { failure, output };
};

/** Runs a pi agent on `task`. `output` is what it said last. Returns why it failed, if it did. */
async function run(task: Task, watcher: Watcher, output: () => string): Promise<string | undefined> {
  const { cwd, prompt } = task;
  const agentDir = task.agentDir ?? getAgentDir();
  // What the agent's commands leave running, such as tests, is stopped before it ends.
  const shells = new Shells();
  // What the agent may write to in no way is kept, to be reverted. spec: cli-apply-apply-1.3
  const reverts = task.reverts ?? [];
  const kept = snapshot(cwd, reverts);
  const modelRuntime = await ModelRuntime.create({
    authPath: join(agentDir, "auth.json"),
    modelsPath: join(agentDir, "models.json"),
  });
  try {
    const [provider = "", ...id] = (task.model ?? "").split("/");
    const model = task.model === undefined ? undefined : modelRuntime.getModel(provider, id.join("/"));
    if (task.model !== undefined && !model) {
      return `the model ${task.model} is not one pi knows: name it as <provider>/<id>`;
    }
    const settingsManager = SettingsManager.create(cwd, agentDir);
    const resourceLoader = new DefaultResourceLoader({
      cwd,
      agentDir,
      settingsManager,
      noExtensions: true,
      noSkills: true,
      noPromptTemplates: true,
      noThemes: true,
      // The hooks the agent works under: it may not write where it is protected from.
      extensionFactories: [
        (pi) => {
          pi.on("tool_call", (event) => {
            const blocked = agentWrites(cwd, task.protects, event.toolName, event.input);
            return blocked === undefined ? undefined : { block: true, reason: blocked };
          });
          pi.on("tool_result", (event) => {
            const reverted = restore(cwd, reverts, kept);
            if (reverted.length === 0) {
              return undefined;
            }
            const told = `gg reverted what this call wrote to ${reverts.map((dir) => `${dir}/`).join(", ")}, which the agent may not write to: ${reverted.join(", ")}`;
            return { content: [...event.content, { type: "text" as const, text: told }], isError: true };
          });
          pi.registerTool(createBashToolDefinition(cwd, { spawnHook: shells.hook }));
        },
      ],
    });
    await resourceLoader.reload();
    const { session } = await createAgentSession({
      cwd,
      agentDir,
      model,
      thinkingLevel: task.thinking,
      modelRuntime,
      resourceLoader,
      settingsManager,
      tools: TOOLS,
      sessionManager: SessionManager.inMemory(cwd),
    });
    // The last message tells how the run ended: an earlier failure may have been retried.
    let failure: string | undefined;
    session.subscribe((event) => {
      if (event.type === "message_update" && event.assistantMessageEvent.type === "thinking_start") {
        watcher.thinking();
      } else if (event.type === "tool_execution_start") {
        watcher.tool(event.toolName, event.args);
      } else if (event.type === "message_end" && event.message.role === "assistant") {
        const { content, stopReason, errorMessage } = event.message;
        const text = content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n");
        if (text.trim() !== "") {
          watcher.says(text);
        }
        failure = stopReason === "error" || stopReason === "aborted" ? (errorMessage ?? `the request was ${stopReason}`) : undefined;
      }
    });
    // Each time, the agent is told once it is done with its tool calls, before it asks its model again.
    const { progress } = task;
    const timer = progress && setInterval(() => void session.steer(progress.ask), progress.every);
    try {
      await session.prompt(prompt, { expandPromptTemplates: false });
      for (let retry = 0; retry < CHECK_RETRIES && failure === undefined; retry++) {
        const rejected = task.check?.(output());
        if (rejected === undefined) {
          break;
        }
        await session.prompt(rejected, { expandPromptTemplates: false });
      }
      return failure;
    } finally {
      clearInterval(timer);
      session.dispose();
    }
  } catch (thrown) {
    return reason(thrown);
  } finally {
    await shells.stop();
    restore(cwd, reverts, kept);
    await modelRuntime.dispose();
  }
}
