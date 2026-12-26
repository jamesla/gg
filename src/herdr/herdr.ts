// herdr: gg tells herdr what its agent is doing, so that gg appears, with its status, in
// herdr's agent pane. An agent supports herdr by reporting its state with herdr's own cli,
// `"$HERDR_BIN_PATH" pane report-agent "$HERDR_PANE_ID" --source … --agent … --state …`,
// which herdr injects into every process of its panes, along with `HERDR_ENV=1`. herdr
// shows an agent that went idle after working as done.

import { spawnSync } from "node:child_process";

/** Set to `1` by herdr in each of its panes: gg runs in herdr when it is. */
export const ENV = "HERDR_ENV";
/** The pane gg runs in, set by herdr. */
export const PANE_ENV = "HERDR_PANE_ID";
/** The herdr binary that owns gg's pane, set by herdr. */
export const BIN_ENV = "HERDR_BIN_PATH";
/** The name gg's agent appears under in herdr, and the source of its reports. */
export const AGENT = "gg";
/** How long a report may take before gg gives up on it: herdr never slows gg down. */
const TIMEOUT_MS = 2000;

/** What gg's agent is doing: working, or done. */
export type Status = "working" | "done";

/** Reports `status` to herdr. */
export type Notify = (status: Status) => void;

/** The state herdr is told for `status`: done is idle after working, which herdr shows as done. */
export function state(status: Status): "working" | "idle" {
  return status === "working" ? "working" : "idle";
}

/** The arguments of the herdr cli that report `status` of gg in `pane`, as report number `seq`. */
export function reportArgs(pane: string, status: Status, seq: number): string[] {
  return ["pane", "report-agent", pane, "--source", AGENT, "--agent", AGENT, "--state", state(status), "--seq", String(seq)];
}

/**
 * What reports gg's status to herdr, configured by the environment `env`. Outside herdr it
 * does nothing. In herdr it runs herdr's cli for each status; a report that fails is left
 * alone, as gg works the same whether herdr hears it or not. Each report is numbered higher
 * than the last, by the clock, so herdr never takes an older status for a newer one.
 */
export function herdr(env: Record<string, string | undefined>, now: () => number = Date.now): Notify {
  const pane = env[PANE_ENV];
  const bin = env[BIN_ENV];
  if (env[ENV] !== "1" || !pane || !bin) {
    return () => {};
  }
  let last = 0;
  return (status) => {
    last = Math.max(now(), last + 1);
    spawnSync(bin, reportArgs(pane, status, last), { stdio: "ignore", timeout: TIMEOUT_MS });
  };
}

/** Runs `work`, reporting to herdr that gg is working while it runs and done once it has. */
export async function working<T>(notify: Notify, work: () => Promise<T>): Promise<T> {
  notify("working");
  try {
    return await work();
  } finally {
    notify("done");
  }
}
