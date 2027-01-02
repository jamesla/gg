// Tells herdr, when it runs gg in one of its panes, whether gg's agent is working or idle.
// spec: herdr-integration-herdr-integration-1.1
import { spawnSync } from "node:child_process";

export type AgentState = "working" | "idle";

export const AGENT = "gg";

let seq = 0;

/** The herdr command that reports the agent's state, or none when herdr is not running gg. */
export function herdrCommand(state: AgentState, env: Record<string, string | undefined> = process.env): string[] | undefined {
  const pane = env.HERDR_PANE_ID;
  if (env.HERDR_ENV !== "1" || !pane) return undefined;
  seq++;
  return [
    env.HERDR_BIN_PATH || "herdr",
    "pane",
    "report-agent",
    pane,
    "--source",
    AGENT,
    "--agent",
    AGENT,
    "--state",
    state,
    "--seq",
    String(seq),
  ];
}

export function notifyHerdr(state: AgentState, env: Record<string, string | undefined> = process.env): void {
  const command = herdrCommand(state, env);
  if (!command) return;
  spawnSync(command[0]!, command.slice(1), { stdio: "ignore", timeout: 5000 });
}

/** Runs `work` with herdr told gg is working, then idle however it ends. */
export async function whileWorking<T>(work: () => Promise<T>, env: Record<string, string | undefined> = process.env): Promise<T> {
  notifyHerdr("working", env);
  try {
    return await work();
  } finally {
    notifyHerdr("idle", env);
  }
}
