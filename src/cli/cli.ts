// gg's command line, defined with crust: each command reads its arguments, flags and
// streams, and gg's config from the environment, and hands them to the code that does it.

import { Crust } from "crustjs";
import { help, renderHelp } from "crustjs/extensions";
import { skills } from "crustjs/skills";
import type { CommandSnapshot } from "crustjs/tooling";

import type { Agent } from "../agent/agent";
import { apply } from "../apply/apply";
import { auth, Lines } from "../auth/auth";
import { EXIT_FAILURE } from "./exit";
import { generate } from "../generate/generate";
import { herdr, working } from "../herdr/herdr";
import { planOutput, preventWrites } from "../hook/hook";
import * as lock from "../state/lock";
import type { Write } from "../agent/log";
import { init } from "../init/init";
import { Keys, planSpecs } from "../plan/plan";
import { scaffold } from "../scaffold/scaffold";
import type { Run } from "../test/run";
import { type Suite, SUITES, test } from "../test/test";

/** Environment variable naming the model gg's agent thinks with, as `<provider>/<id>`; config lives in the environment. */
const MODEL_ENV = "GG_MODEL";
/** Environment variable naming the directory of pi's settings, models and credentials. */
const AGENT_DIR_ENV = "PI_CODING_AGENT_DIR";
/** Environment variable naming the oauth token endpoint `gg auth` exchanges its code at, in place of anthropic's. */
const TOKEN_URL_ENV = "GG_ANTHROPIC_TOKEN_URL";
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

/** A value of gg's config, which lives in the environment. What is not set has none. */
function config(name: string): string | undefined {
  return process.env[name] || undefined;
}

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

/**
 * gg's command line. `gg apply`, `gg generate` and `gg plan` tell herdr, when gg runs in
 * it, that gg is working as they run and done once they have. `agent` is what `gg apply`, `gg generate` and `gg plan` run their skills with,
 * `run` what `gg test` runs the project's suites with.
 */
export function cli(agent: Agent, run: Run) {
  return new Crust("gg", { description: "spec driven development tool" })
    // `gg skills install` links gg's skill, generated from its commands, for agents to use gg.
    .extend(help(), skills())
    .action((context) => usage(context.rootCommand, ["gg"], context))
    .command(
      "apply",
      {
        description:
          "plans and then generates: runs gg plan --fix when specs are added or modified, then the generate skill, which generates src from the specs, runs the evals, bdds and unit tests until they pass and builds the app; refuses while a spec is missing a bdd",
      },
      (command) =>
        command
          .flags({
            force: { type: "boolean", description: "generates even if plan changes are outstanding" },
            verbose: { type: "boolean", description: "logs all output: also what the agent does and thinks, as it happens" },
          })
          .action(async ({ flags, stdin, stdout, stderr, exitCode }) => {
            const keys = new Keys(stdin.stream());
            const options = {
              force: flags.force ?? false,
              verbose: flags.verbose ?? false,
              model: config(MODEL_ENV),
              agentDir: config(AGENT_DIR_ENV),
            };
            exitCode(await working(herdr(process.env), () => apply(agent, process.cwd(), options, keys, stdout.write, stderr.write)));
            await keys.close();
          }),
    )
    .command(
      "auth",
      {
        description:
          "authenticates the pi sdk to an inference provider: signs in to an anthropic subscription plan and stores the credentials securely, for gg's agent to use",
      },
      (command) =>
        command.action(async ({ stdin, stdout, stderr, exitCode }) => {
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
          .action(async ({ flags, stdout, stderr, exitCode }) => {
            const options = {
              force: flags.force ?? false,
              verbose: flags.verbose ?? false,
              model: config(MODEL_ENV),
              agentDir: config(AGENT_DIR_ENV),
            };
            exitCode(await working(herdr(process.env), () => generate(agent, process.cwd(), options, stdout.write, stderr.write)));
          }),
    )
    .command(
      "init",
      {
        description:
          "initialises a new gg project: creates the specs in specs/specs.md and scaffolds the board feature, a working example of a feature spec",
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
          .action(async ({ flags, stdin, stdout, stderr, exitCode }) => {
            const keys = new Keys(stdin.stream());
            const options = {
              fix: flags.fix ?? false,
              verbose: flags.verbose ?? false,
              model: config(MODEL_ENV),
              agentDir: config(AGENT_DIR_ENV),
            };
            exitCode(await working(herdr(process.env), () => planSpecs(agent, process.cwd(), options, keys, stdout.write, stderr.write)));
            await keys.close();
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
        .command("add", { description: "adds a spec to the lockfile, as the spec is now" }, (command) =>
          command
            .args(SPEC_FILE, SPEC_NUMBER)
            .action((context) => changed(lock.add(process.cwd(), context.args["spec-file"], context.args["spec-number"]), context)),
        )
        .command("rm", { description: "removes a spec from the lockfile" }, (command) =>
          command
            .args(SPEC_FILE, SPEC_NUMBER)
            .action((context) => changed(lock.rm(process.cwd(), context.args["spec-file"], context.args["spec-number"]), context)),
        )
        .command(
          "ls",
          {
            description:
              "lists each spec item's state against the lockfile: the added and modified items, then a summary",
          },
          (command) =>
            command
              .flags({ all: { type: "boolean", description: "also lists the unchanged items" } })
              .action(({ flags, stdout }) => stdout.write(lock.ls(process.cwd(), flags.all ?? false))),
        ),
    )
    .command(
      "test",
      { description: "runs the project's unit tests, bdds and evals, streaming their progress, then shows their results as a table, what failed, then a summary" },
      (command) =>
        command
          .flags({
            evals: { type: "boolean", description: "runs just the evals" },
            bdd: { type: "boolean", description: "runs just the bdds" },
            unit: { type: "boolean", description: "runs just the unit tests" },
          })
          .action(async ({ flags, stdout, exitCode }) => {
            const only = SUITES.filter((suite: Suite) => flags[suite] === true);
            exitCode(await test(run, process.cwd(), only, stdout.write));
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
