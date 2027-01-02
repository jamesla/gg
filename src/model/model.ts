// The pi sdk: the model gg's config names, one-shot completions, and coding agent sessions.
// spec: specs-1.5, specs-1.7, config-config-3.1, config-config-3.2, config-config-3.3
import {
  createAgentSession,
  createExtensionRuntime,
  ModelRuntime,
  type AgentSession,
  type ResourceLoader,
  SessionManager,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import { registerBunOAuthFlows } from "@earendil-works/pi-ai/bun-oauth";
import type { Config } from "../config/config.ts";

// A compiled gg embeds pi's oauth flows: it cannot load them from files at runtime.
registerBunOAuthFlows();

export interface Completion {
  text: string;
  tokens: number;
}

/** The tools every gg agent works with. */
export const AGENT_TOOLS = ["read", "bash", "edit", "write", "grep", "find", "ls"];

let runtime: Promise<ModelRuntime> | undefined;

/** One model runtime per process: credentials from pi's agent dir or the provider's env var. */
export function modelRuntime(): Promise<ModelRuntime> {
  runtime ??= ModelRuntime.create();
  return runtime;
}

export async function resolveModel(config: Config) {
  if (config.provider !== "anthropic") {
    throw new Error(`provider "${config.provider}" is not supported; only anthropic is`);
  }
  const [provider, ...rest] = config.model.split("/");
  const id = rest.join("/");
  const model = (await modelRuntime()).getModel(provider!, id);
  if (!model) throw new Error(`unknown model "${config.model}"; set model in .gg.yaml as <provider>/<id>`);
  return model;
}

export function textOf(content: unknown): string {
  if (!Array.isArray(content)) return typeof content === "string" ? content : "";
  return content
    .filter((block: any) => block?.type === "text")
    .map((block: any) => String(block.text))
    .join("");
}

/** The tokens a reply used: those read from the prompt cache are not counted. */
export function tokensOf(usage: any): number {
  if (!usage) return 0;
  return (usage.input ?? 0) + (usage.output ?? 0) + (usage.cacheWrite ?? 0);
}

/** Asks the model once, without tools. */
export async function complete(config: Config, systemPrompt: string, prompt: string): Promise<Completion> {
  const model = await resolveModel(config);
  const message = await (await modelRuntime()).completeSimple(
    model,
    { systemPrompt, messages: [{ role: "user", content: prompt, timestamp: Date.now() }] } as any,
    (config.thinking === "off" ? {} : { reasoning: config.thinking }) as any,
  );
  if ((message as any).stopReason === "error") throw new Error((message as any).errorMessage ?? "the model failed");
  return { text: textOf(message.content), tokens: tokensOf(message.usage) };
}

const SYSTEM_PROMPT = (cwd: string) => `You are gg's coding agent, working in the project at ${cwd}.
You have the tools read, bash, edit, write, grep, find and ls. Use them to inspect and change files and run commands.
Keep every message short and plain. Do exactly what each prompt asks.`;

/** A resource loader with no discovery: gg's agents get only gg's instructions. */
export function resourceLoader(cwd: string): ResourceLoader {
  return {
    getExtensions: () => ({ extensions: [], errors: [], runtime: createExtensionRuntime() }),
    getSkills: () => ({ skills: [], diagnostics: [] }),
    getPrompts: () => ({ prompts: [], diagnostics: [] }),
    getThemes: () => ({ themes: [], diagnostics: [] }),
    getAgentsFiles: () => ({ agentsFiles: [] }),
    getSystemPrompt: () => SYSTEM_PROMPT(cwd),
    getSystemPromptSource: () => undefined,
    getAppendSystemPrompt: () => [],
    getAppendSystemPromptSources: () => [],
    extendResources: () => {},
    reload: async () => {},
  } as unknown as ResourceLoader;
}

export async function createAgent(config: Config, cwd: string): Promise<AgentSession> {
  const model = await resolveModel(config);
  const { session } = await createAgentSession({
    cwd,
    model,
    thinkingLevel: config.thinking as any,
    modelRuntime: await modelRuntime(),
    resourceLoader: resourceLoader(cwd),
    tools: AGENT_TOOLS,
    sessionManager: SessionManager.inMemory(cwd),
    settingsManager: SettingsManager.inMemory({ compaction: { enabled: true }, retry: { enabled: true, maxRetries: 2 } } as any),
  });
  return session;
}
