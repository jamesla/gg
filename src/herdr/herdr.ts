// herdr: gg tells herdr what its agent is doing, so that gg appears, with its status, in
// herdr's agent pane. An agent supports herdr by reporting its state with herdr's own cli,
// `"$HERDR_BIN_PATH" pane report-agent "$HERDR_PANE_ID" --source … --agent … --state …`,
// which herdr injects into every process of its panes, along with `HERDR_ENV=1`. herdr
// shows an agent that went idle after working as done. In a herdr-app terminal, which
// herdr sets `HC_TERMINAL_ID` in, gg reports its status as an OSC 7501 report, the program
// status protocol, written to its terminal, the tty, never to stdout or stderr. While gg
// waits for the user, such as for an answer to a fix plan suggests, it needs input, which
// herdr and herdr-app show as blocked.
// spec: herdr-integration-herdr-integration-1.1, herdr-integration-herdr-integration-1.2, herdr-integration-herdr-integration-1.3, herdr-integration-herdr-integration-1.5

import { spawnSync } from "node:child_process";
import { closeSync, openSync, writeSync } from "node:fs";

/** Set to `1` by herdr in each of its panes: gg runs in herdr when it is. */
export const ENV = "HERDR_ENV";
/** The pane gg runs in, set by herdr. */
export const PANE_ENV = "HERDR_PANE_ID";
/** The herdr binary that owns gg's pane, set by herdr. */
export const BIN_ENV = "HERDR_BIN_PATH";
/** The herdr-app terminal gg runs in, set by herdr-app: gg reports to it with OSC 7501 when it is. */
export const TERMINAL_ENV = "HC_TERMINAL_ID";
/** The terminal of gg's process, which OSC 7501 reports are written to. */
export const TTY = "/dev/tty";
/** The name gg's agent appears under in herdr, and the source of its reports. */
export const AGENT = "gg";
/** How long a report may take before gg gives up on it: herdr never slows gg down. */
const TIMEOUT_MS = 2000;

/** What gg's agent is doing: working, waiting for the user, or done. */
export type Status = "working" | "needs input" | "done";

/** Reports `status` to herdr. */
export type Notify = (status: Status) => void;

/** The state herdr is told for `status`: done is idle after working, which herdr shows as done, and needs input is blocked. */
export function state(status: Status): "working" | "blocked" | "idle" {
  return status === "working" ? "working" : status === "needs input" ? "blocked" : "idle";
}

/** The arguments of the herdr cli that report `status` of gg in `pane`, as report number `seq`. */
export function reportArgs(pane: string, status: Status, seq: number): string[] {
  return ["pane", "report-agent", pane, "--source", AGENT, "--agent", AGENT, "--state", state(status), "--seq", String(seq)];
}

/** The OSC 7501 state of `status`: herdr-app shows a program that needs input as blocked. */
function appState(status: Status): "working" | "blocked" | "done" {
  return status === "needs input" ? "blocked" : status;
}

/** The OSC 7501 report of `status` of gg, the app: `ESC ] 7501 ; state=<state>:app=gg ESC \\`. */
export function osc(status: Status): string {
  return `\x1b]7501;state=${appState(status)}:app=${AGENT}\x1b\\`;
}

/**
 * Reports to the herdr pane gg runs in, as the environment `env` says: herdr's cli runs
 * for each status. A report that fails is left alone, as gg works the same whether herdr
 * hears it or not. Each report is numbered higher than the last, by the clock, so herdr
 * never takes an older status for a newer one. Outside a herdr pane, undefined.
 */
function pane(env: Record<string, string | undefined>, now: () => number): Notify | undefined {
  const id = env[PANE_ENV];
  const bin = env[BIN_ENV];
  if (env[ENV] !== "1" || !id || !bin) {
    return undefined;
  }
  let last = 0;
  return (status) => {
    last = Math.max(now(), last + 1);
    spawnSync(bin, reportArgs(id, status, last), { stdio: "ignore", timeout: TIMEOUT_MS });
  };
}

/**
 * Reports to the herdr-app terminal gg runs in, as the environment `env` says: an OSC 7501
 * report written to the tty `tty`. A tty that cannot be written is left alone. Outside a
 * herdr-app terminal, undefined.
 */
function terminal(env: Record<string, string | undefined>, tty: string): Notify | undefined {
  if (!env[TERMINAL_ENV]) {
    return undefined;
  }
  return (status) => {
    try {
      const fd = openSync(tty, "a");
      try {
        writeSync(fd, osc(status));
      } finally {
        closeSync(fd);
      }
    } catch {
      // No terminal to report to: gg works the same.
    }
  };
}

/**
 * What reports gg's status to herdr, configured by the environment `env`: to the herdr pane
 * and to the herdr-app terminal gg runs in, whichever it runs in. Outside both, it does nothing.
 */
export function herdr(env: Record<string, string | undefined>, now: () => number = Date.now, tty: string = TTY): Notify {
  const reporters = [pane(env, now), terminal(env, tty)].filter((notify): notify is Notify => notify !== undefined);
  return (status) => reporters.forEach((notify) => notify(status));
}

/** Runs `work`, reporting to herdr that gg is working while it runs and done once it has. spec: herdr-integration-herdr-integration-1.4 */
export async function working<T>(notify: Notify, work: () => Promise<T>): Promise<T> {
  notify("working");
  try {
    return await work();
  } finally {
    notify("done");
  }
}
