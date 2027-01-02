import { After, Before, setDefaultTimeout, setWorldConstructor, World, type IWorldOptions } from "@cucumber/cucumber";
import { spawn, type ChildProcess } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { StubModel } from "./stub-model.ts";
import { StubOAuth } from "./stub-oauth.ts";

setDefaultTimeout(180_000);

/** The repository the bdds run from: the gg under test is built from it. */
export const ROOT = process.cwd();

/** The command that runs the built gg: GG_BIN, else the nix build, else the src. */
function ggCommand(): string {
  const bin = process.env.GG_BIN;
  if (bin) return `exec "${bin}" "$@"`;
  const built = join(ROOT, "result", "bin", "gg");
  if (existsSync(built)) return `exec "${built}" "$@"`;
  const bun = process.versions.bun ? process.execPath : "bun";
  return `exec "${bun}" "${join(ROOT, "src", "main.ts")}" "$@"`;
}

export interface Run {
  code: number | null;
  stdout: string;
  stderr: string;
  output: string;
}

export class Running {
  output = "";
  stdout = "";
  stderr = "";
  exited: Promise<number | null>;
  code: number | null | undefined = undefined;
  constructor(readonly child: ChildProcess) {
    child.stdout?.on("data", (d) => {
      this.stdout += d;
      this.output += d;
    });
    child.stderr?.on("data", (d) => {
      this.stderr += d;
      this.output += d;
    });
    this.exited = new Promise((resolve) =>
      child.on("close", (code) => {
        this.code = code;
        resolve(code);
      }),
    );
  }
  get done(): boolean {
    return this.code !== undefined;
  }
  async waitFor(pattern: string | RegExp, timeoutMs = 120_000): Promise<boolean> {
    const end = Date.now() + timeoutMs;
    const hit = () => (typeof pattern === "string" ? this.output.includes(pattern) : pattern.test(this.output));
    while (Date.now() < end) {
      if (hit()) return true;
      if (this.done) return hit();
      await new Promise((r) => setTimeout(r, 50));
    }
    return hit();
  }
  write(text: string): void {
    this.child.stdin?.write(text);
  }
  endInput(): void {
    this.child.stdin?.end();
  }
  kill(): void {
    if (!this.done) this.child.kill("SIGKILL");
  }
}

export class GgWorld extends World {
  base = "";
  dir = "";
  home = "";
  bin = "";
  agentDir = "";
  herdrLog = "";
  env: Record<string, string> = {};
  model = new StubModel();
  oauth?: StubOAuth;
  last?: Run;
  running?: Running;
  snapshots = new Map<string, string | undefined>();

  constructor(options: IWorldOptions) {
    super(options);
  }

  async setUp(): Promise<void> {
    this.base = realpathSync(mkdtempSync(join(tmpdir(), "gg-bdd-")));
    this.dir = join(this.base, "project");
    this.home = join(this.base, "home");
    this.bin = join(this.base, "bin");
    this.agentDir = join(this.home, ".pi", "agent");
    this.herdrLog = join(this.base, "herdr.log");
    mkdirSync(this.dir, { recursive: true });
    mkdirSync(this.home, { recursive: true });
    mkdirSync(this.bin, { recursive: true });
    const gg = join(this.bin, "gg");
    writeFileSync(gg, `#!/bin/sh\n${ggCommand()}\n`);
    chmodSync(gg, 0o755);
    const herdr = join(this.bin, "herdr");
    writeFileSync(herdr, `#!/bin/sh\necho "$*" >> "${this.herdrLog}"\n`);
    chmodSync(herdr, 0o755);
    await this.model.start();
    this.model.writeAgentDir(this.agentDir);
    const inherited = { ...process.env } as Record<string, string>;
    for (const key of Object.keys(inherited)) {
      if (key.startsWith("GG_") || key.startsWith("HERDR_") || key.startsWith("ANTHROPIC_") || key.startsWith("PI_")) {
        delete inherited[key];
      }
    }
    delete inherited.CLAUDE_PROJECT_DIR;
    this.env = {
      ...inherited,
      HOME: this.home,
      XDG_CONFIG_HOME: join(this.home, ".config"),
      XDG_DATA_HOME: join(this.home, ".local", "share"),
      PATH: `${this.bin}:${process.env.PATH ?? ""}`,
      PI_CODING_AGENT_DIR: this.agentDir,
      ANTHROPIC_API_KEY: "stub-key",
      GIT_AUTHOR_NAME: "gg bdd",
      GIT_AUTHOR_EMAIL: "bdd@example.com",
      GIT_COMMITTER_NAME: "gg bdd",
      GIT_COMMITTER_EMAIL: "bdd@example.com",
      NO_COLOR: "1",
    };
  }

  async tearDown(): Promise<void> {
    this.running?.kill();
    await this.model.stop();
    await this.oauth?.stop();
    if (this.base) rmSync(this.base, { recursive: true, force: true });
  }

  path(relative: string): string {
    return join(this.dir, relative);
  }

  write(relative: string, content: string): void {
    const file = this.path(relative);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content.endsWith("\n") ? content : `${content}\n`);
  }

  read(relative: string): string | undefined {
    const file = this.path(relative);
    return existsSync(file) ? readFileSync(file, "utf8") : undefined;
  }

  spawn(command: string, cwd = this.dir): Running {
    const child = spawn("sh", ["-c", command], { cwd, env: this.env, stdio: ["pipe", "pipe", "pipe"] });
    return new Running(child);
  }

  /** Runs a command to completion. Stdin gets `input`, then is closed. */
  async run(command: string, options: { cwd?: string; input?: string; timeoutMs?: number } = {}): Promise<Run> {
    const running = this.spawn(command, options.cwd);
    running.write(options.input ?? "\n");
    running.endInput();
    const timer = setTimeout(() => running.kill(), options.timeoutMs ?? 170_000);
    const code = await running.exited;
    clearTimeout(timer);
    this.last = { code, stdout: running.stdout, stderr: running.stderr, output: running.output };
    return this.last;
  }

  async mustRun(command: string, options: { cwd?: string; input?: string } = {}): Promise<Run> {
    const run = await this.run(command, options);
    if (run.code !== 0) {
      throw new Error(`\`${command}\` exited ${run.code}:\n${run.output}`);
    }
    return run;
  }

  /** The output of the last command, or of the running one. */
  get output(): string {
    if (this.running) return this.running.output;
    if (!this.last) throw new Error("no command has been run");
    return this.last.output;
  }
}

setWorldConstructor(GgWorld);

Before(async function (this: GgWorld) {
  await this.setUp();
});

After(async function (this: GgWorld) {
  await this.tearDown();
});
