// The gg binary: gg's command line, run on the process's arguments and streams.

import { registerBunOAuthFlows } from "@earendil-works/pi-ai/bun-oauth";
import { execute } from "crustjs";

import { piAgent } from "./agent/agent";
import { cli } from "./cli/cli";
import { CUCUMBER_ENV, runBddsOf } from "./test/cucumber";
import { run } from "./test/run";

// gg runs the bdds as a gg of its own, the bdd runner, which the programs the bdds start do not inherit.
if (process.env[CUCUMBER_ENV] !== undefined) {
  delete process.env[CUCUMBER_ENV];
  process.exit(await runBddsOf(process.argv.slice(2), process.cwd()));
}

// A compiled binary holds pi's sign in flows itself: pi cannot load them from its files.
registerBunOAuthFlows();
await execute(cli(piAgent, run));
