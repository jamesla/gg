// The real runners behind `gg test`: bun for units, a gg worker per scenario, an agent per eval.
// spec: cli-test-test-1.1
import { startAgent } from "../agent/agent.ts";
import type { Config } from "../config/config.ts";
import { complete } from "../model/model.ts";
import { runScenario } from "./bdd.ts";
import { runEval } from "./evals.ts";
import type { TestDeps } from "./test.ts";
import { runUnit } from "./unit.ts";
import { selfShellEnv } from "../self/self.ts";

export function testDeps(root: string, config: Config): TestDeps {
  // eval agents run gg and bun through bash, whether or not they are on the PATH
  Object.assign(process.env, selfShellEnv());
  return {
    unit: runUnit,
    scenario: runScenario,
    evaluate: (e, limit) =>
      runEval(e, limit, {
        agent: () => startAgent(config, root),
        grade: (system, prompt) => complete(config, system, prompt),
      }),
  };
}
