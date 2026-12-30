// gg's command line, defined with crust: each command reads its arguments, flags and
// streams, and gg's config from the environment and the project's .gg.yaml, and hands them
// to the code that does it.

import { dirname } from "node:path";

import { artifactPath, Crust, defineExtension } from "crustjs";
import { help, renderHelp, version } from "crustjs/extensions";
import { skills } from "crustjs/skills";
import type { CommandSnapshot } from "crustjs/tooling";

import type { Agent } from "../agent/agent";
import { apply } from "../apply/apply";
import { auth, Lines } from "../auth/auth";
import { EXIT_FAILURE } from "./exit";
import { findConfig, outsideProject, readConfig, type Thinking } from "../config/config";
import { generate, PROGRESS_SECONDS } from "../generate/generate";
import { pause, processTerminal } from "../apply/pause";
import { herdr, working } from "../herdr/herdr";
import { planOutput, preventWrites } from "../hook/hook";
import * as lock from "../state/lock";
import type { Write } from "../agent/log";
import { init } from "../init/init";
import { Keys, planSpecs } from "../plan/plan";
import { scaffold } from "../scaffold/scaffold";
import { installSkill } from "../skill/skill";
import type { Run } from "../test/run";
import { singleOf, type Suite, SUITE_FLAGS, SUITES, test } from "../test/test";
import { VERSION } from "../version/version";

/** Environment variable naming the model gg's agent thinks with, as `<provider>/<id>`; it wins over the model of .gg.yaml. */
const MODEL_ENV = "GG_MODEL";
/** Environment variable naming the directory of pi's settings, models and credentials. */
const AGENT_DIR_ENV = "PI_CODING_AGENT_DIR";
/** Environment variable naming the oauth token endpoint `gg auth` exchanges its code at, in place of anthropic's. */
const TOKEN_URL_ENV = "GG_ANTHROPIC_TOKEN_URL";
/** Environment variable setting how often, in seconds, the generate agent is asked for a progress overview. */
const PROGRESS_ENV = "GG_PROGRESS_INTERVAL";
/** Environment variable naming the project directory, as claude sets it for its hooks. */
const PROJECT_DIR_ENV = "CLAUDE_PROJECT_DIR";

const EXIT_USAGE = 2;
/** The exit code with which a hook blocks what claude was about to do. */
const EXIT_BLOCK = 2;

/** The streams and the exit code of the command that runs. */
interface Streams {
  stdout: { write: Write };
  stderr: { write: Write };
  exitCode: (code: number) => void;
}

/** A value of gg's config that lives in the environment. What is not set has none. */
function config(name: string): string | undefined {
  return process.env[name] || undefined;
}

/**
 * How often, in seconds, the environment says the generate agent is asked for a progress
 * overview: when it does not say so, or not as a number of seconds above zero, every 5 minutes.
 */
export function progressSeconds(value: string | undefined): number {
  const seconds = Number(value);
  return value !== undefined && Number.isFinite(seconds) && seconds > 0 ? seconds : PROGRESS_SECONDS;
}

/**
 * What gg's agent is configured with: the model the environment names, or else the one the
 * project's .gg.yaml does, and how hard it thinks, as .gg.yaml says. Says on stderr why
 * .gg.yaml cannot be read, if it cannot.
 */
function model({ stderr, exitCode }: Streams): { model: string | undefined; thinking?: Thinking } | undefined {
  const read = readConfig(process.cwd());
  if (read.failure !== undefined) {
    stderr.write(`gg: ${read.failure}\n`);
    exitCode(EXIT_FAILURE);
    return undefined;
  }
  const { thinking } = read.config;
  return { model: config(MODEL_ENV) ?? read.config.model, ...(thinking === undefined ? {} : { thinking }) };
}

/** gg refuses to run outside a gg project: why, as gg says it. */
class OutsideProject extends Error {}

/**
 * The commands of gg that run outside a gg project: gg itself and those that only show
 * help, such as `gg state` without one of its commands, and `gg init`, which starts one.
 */
function runsAnywhere(path: ReadonlyArray<string>, subCommands: object): boolean {
  return path.length === 1 || path.join(" ") === "gg init" || Object.keys(subCommands).length > 0;
}

/**
 * Refuses to run a command of gg, but init and help, unless a .gg.yaml is found in the
 * current directory or one of its parents: a gg project. `--help` never runs its command,
 * so it is never refused.
 */
const inProject = defineExtension("gg:project")
  .preRun(({ commandPath, command }) => {
    const failure = runsAnywhere(commandPath, command.subCommands) ? undefined : outsideProject(process.cwd());
    if (failure !== undefined) {
      throw new OutsideProject(failure);
    }
  })
  .onError((error, { stderr }) => (error instanceof OutsideProject ? () => stderr.write(`gg: ${error.message}\n`) : undefined));

/** The commands of gg that run its agent in a project, and so keep gg's skill in it the latest. */
const AGENT_COMMANDS = new Set(["gg apply", "gg generate", "gg plan"]);

/**
 * Once `gg apply`, `gg generate` or `gg plan` has run in a gg project, installs the latest
 * gg skill, the running gg's, into the project as a local agent skill. Help leaves it.
 */
const projectSkill = defineExtension("gg:skill").postRun(({ commandPath }, outcome) => {
  const config = findConfig(process.cwd());
  if (outcome.status !== "completed" || !AGENT_COMMANDS.has(commandPath.join(" ")) || config === undefined) {
    return;
  }
  // The skill of the running gg: in `skills/gg` next to its binary, where its build writes it.
  installSkill(artifactPath("skills/gg"), dirname(config));
});

/**
 * Ends a command that changed the project's files without output, such as a `gg state`
 * command that changed the lockfile, saying on stderr why it failed.
 */
function changed(failure: string | undefined, { stderr, exitCode }: Streams): void {
  if (failure !== undefined) {
    stderr.write(`gg: ${failure}\n`);
    exitCode(EXIT_FAILURE);
  }
}

/** Ends a command that needs one of its own commands named: shows its help as a usage error. */
async function usage(command: CommandSnapshot, path: ReadonlyArray<string>, { stderr, exitCode }: Streams): Promise<void> {
  stderr.write(`${await renderHelp(command, path)}\n`);
  exitCode(EXIT_USAGE);
}

const NAME = { name: "arg", type: "string", required: true, description: "name of the feature: letters, digits, - and _, with / between directories" } as const;
const SPEC_FILE = { name: "spec-file", type: "string", required: true, description: "path of the spec file, relative to the project root" } as const;
const SPEC_NUMBER = { name: "spec-number", type: "string", required: true, description: "number of the item within the file" } as const;
/** The flag naming the headings and parent items an item sits under, for a number the file repeats. */
const SPEC_PATH = {
  type: "string",
  description: "the headings and parent items the item sits under, e.g. 'plan > 1. requirements > 1.9': needed when the file repeats its number",
} as const;

/**
 * gg's command line. `gg apply`, `gg generate` and `gg plan` tell herdr, when gg runs in
 * it, that gg is working as they run and done once they have, and `gg apply` and `gg plan` that
 * it needs input while it waits for an answer to a fix. `gg apply`, run interactively, waits for a key
 * once it is done. `agent` is what `gg apply`, `gg generate` and `gg plan` run their skills with,
 * `run` what `gg test` runs the project's suites with.
 */
export function cli(agent: Agent, run: Run) {
  return new Crust("gg", { description: "spec driven development tool" })
    // `gg skills install` links gg's skill, generated from its commands, for agents to use gg.
    // spec: cli-version-version-1.1, cli-version-version-3.1
    .extend(help(), version(VERSION), skills(), inProject, projectSkill)
    .action((context) => usage(context.rootCommand, ["gg"], context))
    .command(
      "apply",
      {
        description:
          "plans and then generates: runs gg plan --fix when specs are added or modified, then the generate skill, which generates src from the specs, runs the evals, bdds and unit tests of the changed specs until they pass and builds the app; refuses while a spec is missing a bdd",
      },
      (command) =>
        command
          .flags({
            force: { type: "boolean", description: "generates even if plan changes are outstanding" },
            verbose: { type: "boolean", description: "logs all output: also what the agent does and thinks, as it happens" },
            "full-regression-suite": { type: "boolean", description: "runs all tests, not only those of the changed specs (takes a long time)" },
          })
          .action(async (context) => {
            const { flags, stdin, stdout, stderr, exitCode } = context;
            const configured = model(context);
            if (configured === undefined) {
              return;
            }
            const keys = new Keys(stdin.stream());
            const notify = herdr(process.env);
            const options = {
              force: flags.force ?? false,
              verbose: flags.verbose ?? false,
              fullRegressionSuite: flags["full-regression-suite"] ?? false,
              ...configured,
              agentDir: config(AGENT_DIR_ENV),
              progressSeconds: progressSeconds(config(PROGRESS_ENV)),
              notify,
            };
            const code = await working(notify, () => apply(agent, process.cwd(), options, keys, stdout.write, stderr.write));
            await keys.close();
            // spec: cli-apply-apply-1.17, cli-apply-apply-1.18, cli-apply-apply-1.19
            await pause(processTerminal(), stderr.write);
            exitCode(code);
          }),
    )
    .command(
      "auth",
      {
        description:
          "authenticates the pi sdk to an inference provider: signs in to an anthropic subscription plan and stores the credentials securely, for gg's agent to use",
      },
      (command) =>
        command.action(async (context) => {
          const { stdin, stdout, stderr, exitCode } = context;
          // The inference provider .gg.yaml names is one gg supports: anthropic, through oauth.
          if (model(context) === undefined) {
            return;
          }
          const lines = new Lines(stdin.stream());
          exitCode(await auth(config(AGENT_DIR_ENV), lines, stdout.write, stderr.write, config(TOKEN_URL_ENV)));
          await lines.close();
        }),
    )
    .command(
      "generate",
      {
        description:
          "generates the project's src from its specs, as the generate skill says, with an agent of the pi sdk; refuses while a spec is missing a bdd or specs are added or modified since they passed plan",
      },
      (command) =>
        command
          .flags({
            force: { type: "boolean", description: "generates even if specs are added or modified since they passed plan" },
            verbose: { type: "boolean", description: "logs all output: also what the agent does and thinks, as it happens" },
          })
          .action(async (context) => {
            const { flags, stdout, stderr, exitCode } = context;
            const configured = model(context);
            if (configured === undefined) {
              return;
            }
            const options = {
              force: flags.force ?? false,
              verbose: flags.verbose ?? false,
              ...configured,
              agentDir: config(AGENT_DIR_ENV),
              progressSeconds: progressSeconds(config(PROGRESS_ENV)),
            };
            exitCode(await working(herdr(process.env), () => generate(agent, process.cwd(), options, stdout.write, stderr.write)));
          }),
    )
    .command(
      "init",
      {
        description:
          "initialises a new gg project in a git repository, creating only what is missing: the specs in specs/specs.md, the board feature, a working example of a feature spec, when it creates the specs directory, the config .gg.yaml and CLAUDE.md, which tells other agents not to modify the source",
      },
      (command) => command.action((context) => changed(init(process.cwd()), context)),
    )
    .command(
      "plan",
      {
        description:
          "plans the specs that drifted from the lockfile with the plan skill, run by an agent of the pi sdk, then generates a bdd for each spec no bdd covers; with --fix, lets you accept or reject each fix",
      },
      (command) =>
        command
          .flags({
            fix: { type: "boolean", description: "suggests fixes: accept or reject each fix, accepted fixes are applied" },
            verbose: { type: "boolean", description: "logs all output: also what the agent says, does and thinks, as it happens" },
          })
          .action(async (context) => {
            const { flags, stdin, stdout, stderr, exitCode } = context;
            const configured = model(context);
            if (configured === undefined) {
              return;
            }
            const keys = new Keys(stdin.stream());
            const notify = herdr(process.env);
            const options = {
              fix: flags.fix ?? false,
              verbose: flags.verbose ?? false,
              ...configured,
              agentDir: config(AGENT_DIR_ENV),
              notify,
            };
            const code = await working(notify, () => planSpecs(agent, process.cwd(), options, keys, stdout.write, stderr.write));
            await keys.close();
            exitCode(code);
          }),
    )
    .command("scaffold", { description: "scaffolds new parts of a gg project" }, (scaffolds) =>
      scaffolds
        .action((context) => usage(context.command, ["gg", "scaffold"], context))
        .command(
          "feature",
          { description: "scaffolds a new feature: creates the document specs/<arg>/<arg>.md, from the feature template, to write the feature's specs in" },
          (command) => command.args(NAME).action((context) => changed(scaffold(process.cwd(), context.args.arg), context)),
        ),
    )
    .command("state", { description: "manages the state of the specs: the lockfile specs.lock" }, (state) =>
      state
        .action((context) => usage(context.command, ["gg", "state"], context))
        .command("add", { description: "adds a spec to the lockfile as planned, as the spec is now, changing only that item" }, (command) =>
          command
            .args(SPEC_FILE, SPEC_NUMBER)
            .flags({ path: SPEC_PATH, applied: { type: "boolean", description: "marks the item applied instead of planned" } })
            .action((context) => {
              const { args, flags } = context;
              changed(lock.add(process.cwd(), args["spec-file"], args["spec-number"], flags.path, flags.applied ?? false), context);
            }),
        )
        .command("rm", { description: "removes a spec from the lockfile, changing only that item" }, (command) =>
          command
            .args(SPEC_FILE, SPEC_NUMBER)
            .flags({ path: SPEC_PATH })
            .action((context) => changed(lock.rm(process.cwd(), context.args["spec-file"], context.args["spec-number"], context.flags.path), context)),
        )
        .command(
          "ls",
          {
            description:
              "lists each spec item's state against the lockfile: the added, modified, planned and removed items, then a summary",
          },
          (command) =>
            command
              .flags({ all: { type: "boolean", description: "shows all items, including the applied ones" } })
              .action(({ flags, stdout }) => stdout.write(lock.ls(process.cwd(), flags.all ?? false))),
        ),
    )
    .command(
      "test",
      { description: "runs the project's unit tests, bdds and evals, streaming their progress, then shows their results as a table, what failed, then a summary" },
      (command) =>
        command
          .flags({
            evals: { type: "boolean", description: "runs only the evals" },
            bdd: { type: "boolean", description: "runs only the bdds" },
            unit: { type: "boolean", description: "runs only the unit tests" },
            spec: {
              type: "string",
              description: "runs only a single test: the eval of that id or the bdd scenario of that tag, e.g. --spec cli-test-test-2.1",
            },
          })
          .action(async ({ flags, stdout, stderr, exitCode }) => {
            const only = SUITES.filter((suite: Suite) => flags[SUITE_FLAGS[suite] as keyof typeof flags] === true);
            // gg's agent runs each eval, as a prompt, and grades it. spec: cli-test-test-1.9, cli-test-test-1.12
            const grader = { agent, model: config(MODEL_ENV), agentDir: config(AGENT_DIR_ENV) };
            if (flags.spec === undefined) {
              exitCode(await test(run, process.cwd(), only, stdout.write, Date.now, undefined, grader));
              return;
            }
            // spec: cli-test-test-3.5
            const found = singleOf(process.cwd(), flags.spec, only);
            if ("failure" in found) {
              changed(found.failure, { stderr, exitCode, stdout });
              return;
            }
            exitCode(await test(run, process.cwd(), only, stdout.write, Date.now, found.single, grader));
          }),
    )
    .command("hook", { description: "runs a claude hook of the project on the hook input on stdin", hidden: true }, (hook) =>
      hook
        .action((context) => usage(context.command, ["gg", "hook"], context))
        .command("prevent-writes", { description: "blocks claude from writing where it may not" }, (command) =>
          command.action(async (context) => blocks(preventWrites(await context.stdin.text(), config(PROJECT_DIR_ENV)), context)),
        )
        .command("plan-output", { description: "blocks output of the plan skill that does not match its schema" }, (command) =>
          command.action(async (context) => blocks(planOutput(await context.stdin.text()), context)),
        ),
    );
}

/** Ends a claude hook: one that blocks tells claude why on stderr. */
function blocks(why: string | undefined, { stderr, exitCode }: Streams): void {
  if (why !== undefined) {
    stderr.write(`${why}\n`);
    exitCode(EXIT_BLOCK);
  }
}
