// The running log of what an agent does while it works, kept minimal: one line per
// command it runs, e.g. `bash(git diff --stat) ...`, and one per run of one other
// activity, e.g. `reading 2 files ...`.

/** Where text is written as it arrives: gg's stdout or stderr. */
export type Write = (text: string) => void;

/** What an agent is doing, as the running log names it. */
export type Activity = "thinking" | "reading" | "searching" | "writing" | "calling";

/** The activity each tool of an agent is. A tool that is not named is called. */
const TOOLS: Record<string, Activity> = {
  read: "reading",
  grep: "searching",
  glob: "searching",
  find: "searching",
  ls: "searching",
  edit: "writing",
  write: "writing",
  notebookedit: "writing",
};

/** The name of the tool that runs a command, which the running log shows. */
const BASH = "bash";
/** Shown in place of a command the running log cannot read. */
const UNKNOWN_COMMAND = "...";

/** True for the tool that runs a command. */
export function isBash(tool: string): boolean {
  return tool.toLowerCase() === BASH;
}

/** The activity a call of the tool `name` is. */
export function activityOf(name: string): Activity {
  return TOOLS[name.toLowerCase()] ?? "calling";
}

/** The activity done `n` times, e.g. "reading 5 files". */
export function describe(activity: Activity, n: number): string {
  const s = n === 1 ? "" : "s";
  const described: Record<Activity, string> = {
    thinking: "thinking",
    reading: `reading ${n} file${s}`,
    searching: `searching for ${n} pattern${s}`,
    writing: `writing ${n} file${s}`,
    calling: `calling ${n} tool${s}`,
  };
  return described[activity];
}

/** A command as the running log shows it: in full, never truncated, on one line. */
export function oneLine(command: string): string {
  const words = command.split(/\s+/).filter((word) => word !== "");
  return words.length === 0 ? UNKNOWN_COMMAND : words.join(" ");
}

/** The running log, written to `err` as it happens. Nothing is written unless `verbose`. */
export class Log {
  /** The activity on the log line that has not been ended yet, with how many times in a row it has happened. */
  private open: { activity: Activity; n: number } | undefined;

  constructor(
    private readonly verbose: boolean,
    private readonly err: Write,
  ) {}

  private progress(text: string): void {
    if (this.verbose) {
      this.err(text);
    }
  }

  /**
   * Adds an activity to the log. An activity repeated straight away is counted on the open
   * log line, written again from its start (it only ever grows), so a terminal shows one
   * line that keeps up. Any other activity starts a new line.
   */
  activity(activity: Activity): void {
    let n = 1;
    if (this.open?.activity === activity) {
      // Thinking is not counted: the line already says it.
      if (activity === "thinking") {
        return;
      }
      n = this.open.n + 1;
    } else {
      this.end();
    }
    this.open = { activity, n };
    this.progress(`${n === 1 ? "" : "\r"}${describe(activity, n)} ...`);
  }

  /** Logs a command on a line of its own. */
  bash(command: string): void {
    this.end();
    this.progress(`bash(${oneLine(command)}) ...\n`);
  }

  /** Logs a call of the tool `name` whose input is `input`. */
  tool(name: string, input: unknown): void {
    if (isBash(name)) {
      const command = (input as { command?: unknown } | null)?.command;
      this.bash(typeof command === "string" ? command : "");
    } else {
      this.activity(activityOf(name));
    }
  }

  /** Ends the open log line, if any. */
  end(): void {
    if (this.open) {
      this.open = undefined;
      this.progress("\n");
    }
  }
}
