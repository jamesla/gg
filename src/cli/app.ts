// gg's commands, wired together with crust.
// spec: specs-1.2, specs-1.6, specs-1.7, specs-1.8, cli-version-version-1.1, cli-state-state-1.1
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { Crust } from "crustjs";
import { help, version } from "crustjs/extensions";
import { skills } from "crustjs/skills";
import pkg from "../../package.json" with { type: "json" };
import { startAgent } from "../agent/agent.ts";
import { apply } from "../apply/apply.ts";
import { auth, TOKEN_URL } from "../auth/auth.ts";
import { CHECK_SYSTEM, checkPrompt, parseVerdict } from "../check/check.ts";
import { loadConfig, requireRoot, type Config } from "../config/config.ts";
import { whileWorking } from "../herdr/herdr.ts";
import { init } from "../init/init.ts";
import { readLine, waitForKey } from "../io/io.ts";
import { complete } from "../model/model.ts";
import { plan } from "../plan/plan.ts";
import { scaffoldFeature } from "../scaffold/scaffold.ts";
import { addItem, rejectionLines, type Checker } from "../state/add.ts";
import { projectRows } from "../state/lock.ts";
import { formatLs } from "../state/ls.ts";
import { removeItem } from "../state/rm.ts";
import { testDeps } from "../test/deps.ts";
import { report, runTests, type SuiteName } from "../test/test.ts";

const write = (text: string) => void process.stdout.write(text);

/** The project root, with the process moved into it. */
function project(): { root: string; config: Config } {
  const root = requireRoot();
  process.chdir(root);
  return { root, config: loadConfig(root) };
}

const checker =
  (config: Config): Checker =>
  async (item, files) =>
    parseVerdict((await complete(config, CHECK_SYSTEM, checkPrompt(item, files))).text);

export const app = new Crust("gg", { description: "spec driven development: specs -> bdd -> src", version: pkg.version })
  .extend(help(), version(), skills({ defaultScope: "project" }))
  .command("init", { description: "Initialises a gg project in the current git repository" }, (c) =>
      c.action(() => {
      const created = init(process.cwd());
      write(created.length === 0 ? "Nothing to create: the project is already initialised.\n" : created.map((f) => `created ${f}\n`).join(""));
    }),
  )
  .command("auth", { description: "Signs gg's agent in to its inference provider (anthropic oauth)" }, (c) =>
      c.action(async () => {
      const { config } = project();
      await auth({
        agentDir: getAgentDir(),
        tokenUrl: process.env.GG_ANTHROPIC_TOKEN_URL || TOKEN_URL,
        provider: config.provider,
        write,
        readLine: () => readLine(),
      });
    }),
  )
  .command("scaffold", { description: "Scaffolds new parts of a gg project" }, (c) =>
      c
      .command("feature", { description: "Creates specs/<name>/<name>.md from the feature template" }, (f) =>
      f
          .args({ name: "name", type: "string", required: true, description: "The feature's name" })
          .action(({ args }) => {
            const { root } = project();
            write(`created ${scaffoldFeature(root, args.name)}\n`);
          }),
      ),
  )
  .command("state", { description: "Manages spec state in the lockfile specs.lock" }, (c) =>
      c
      .command("add", { description: "Checks a spec item and adds it to the lockfile as planned" }, (s) =>
      s
          .args({ name: "file", type: "string", required: true, description: "The spec file, e.g. specs/plan/plan.md" }, { name: "number", type: "string", required: true, description: "The item's number, e.g. 1.2" })
          .flags({
            path: { type: "string", description: "The headings and parent items the item sits under, joined with >, e.g. 'plan > 1. requirements > 1.9'" },
            applied: { type: "boolean", description: "Marks the item applied instead of planned" },
          })
          .action(async ({ args, flags, exitCode }) => {
            const { root, config } = project();
            const result = await addItem(root, args.file, args.number, { path: flags.path, applied: flags.applied }, checker(config));
            if (result.ok) {
              write(`${args.file} ${args.number} <${flags.applied ? "applied" : "planned"}>\n`);
              return;
            }
            write(`${rejectionLines(args.file, args.number, result).join("\n")}\n`);
            exitCode(1);
          }),
      )
      .command("ls", { description: "Shows each spec item's state against the lockfile" }, (s) =>
      s
          .flags({ all: { type: "boolean", description: "Shows all items, including applied ones" } })
          .action(({ flags }) => {
            const { root } = project();
            write(formatLs(projectRows(root), Boolean(flags.all)));
          }),
      )
      .command("rm", { description: "Removes a spec item from the lockfile" }, (s) =>
      s
          .args({ name: "file", type: "string", required: true, description: "The spec file, e.g. specs/plan/plan.md" }, { name: "number", type: "string", required: true, description: "The item's number, e.g. 1.2" })
          .flags({
            path: { type: "string", description: "The headings and parent items the item sits under, joined with >, e.g. 'plan > 1. requirements > 1.9'" },
          })
          .action(({ args, flags }) => {
            const { root } = project();
            removeItem(root, args.file, args.number, flags.path);
            write(`removed ${args.file} ${args.number}\n`);
          }),
      ),
  )
  .command("plan", { description: "Checks the specs, adds drifted items to state and writes their tests" }, (c) =>
      c
      .flags({ verbose: { type: "boolean", description: "Logs all output" } })
      .action(async ({ flags, exitCode }) => {
        const { root, config } = project();
        const code = await whileWorking(() =>
          plan(root, {
            check: checker(config),
            agent: () => startAgent(config, root, flags.verbose ? { onText: (t) => write(`${t}\n`), onVerbose: (l) => write(`${l}\n`) } : {}),
            write,
            error: (text) => void process.stderr.write(text),
          }),
        );
        exitCode(code);
      }),
  )
  .command("apply", { description: "Generates src from the planned specs until the tests pass" }, (c) =>
      c
      .flags({
        force: { type: "boolean", description: "Starts despite added or modified specs" },
        verbose: { type: "boolean", description: "Logs all output" },
        "full-regression-suite": { type: "boolean", description: "Runs all tests" },
      })
      .action(async ({ flags, exitCode }) => {
        const { root, config } = project();
        const code = await whileWorking(() =>
          apply(
            root,
            { force: Boolean(flags.force), verbose: Boolean(flags.verbose), fullRegressionSuite: Boolean(flags["full-regression-suite"]) },
            {
              agent: (onText, onVerbose) => startAgent(config, root, onVerbose ? { onText, onVerbose } : { onText }),
              test: (ids) =>
                runTests(root, { suites: ["unit", "bdd", "evals"], ids, parallel: config.parallel, evalTokens: config.evalTokens }, testDeps(root, config), () => {}),
              check: checker(config),
              write,
              progressMs: Number(process.env.GG_PROGRESS_INTERVAL || 300) * 1000,
              iterations: config.iterations,
            },
          ),
        );
        if (code === 0 || code === 1) await waitForKey();
        exitCode(code);
      }),
  )
  .command("test", { description: "Runs the unit tests, bdds and evals" }, (c) =>
      c
      .flags({
        evals: { type: "boolean", description: "Runs only evals" },
        bdd: { type: "boolean", description: "Runs only bdds" },
        unit: { type: "boolean", description: "Runs only unit tests" },
        spec: { type: "string", description: "Runs only the tests of a single spec item, e.g. cli-test-test-1.1" },
      })
      .action(async ({ flags, exitCode }) => {
        const { root, config } = project();
        const picked = (["unit", "bdd", "evals"] as SuiteName[]).filter((s) => flags[s]);
        const summary = await runTests(
          root,
          { suites: picked.length > 0 ? picked : ["unit", "bdd", "evals"], spec: flags.spec, parallel: config.parallel, evalTokens: config.evalTokens },
          testDeps(root, config),
          (line) => write(`${line}\n`),
        );
        write(`${report(summary)}\n`);
        exitCode(summary.ok ? 0 : 1);
      }),
  );
