// The gg binary: gg's command line, run on the process's arguments and streams.

import { registerBunOAuthFlows } from "@earendil-works/pi-ai/bun-oauth";
import { execute } from "crustjs";

import { piAgent } from "./agent/agent";
import { cli } from "./cli/cli";
import { inEval, stubbed } from "./stub/stub";
import { CUCUMBER_ENV, runBddsOf } from "./test/cucumber";
import { run } from "./test/run";

// gg runs the bdds as a gg of its own, the bdd runner, which the programs the bdds start do not inherit.
if (process.env[CUCUMBER_ENV] !== undefined) {
  delete process.env[CUCUMBER_ENV];
  process.exit(await runBddsOf(process.argv.slice(2), process.cwd()));
}

// A compiled binary holds pi's sign in flows itself: pi cannot load them from its files.
registerBunOAuthFlows();
// In an eval, gg answers from its stubs: its agent thinks with the stubbed model. spec: cli-test-test-1.17.1
await execute(cli(inEval(process.env) ? stubbed(piAgent) : piAgent, run));
