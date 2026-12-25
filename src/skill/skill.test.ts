import { expect, test } from "bun:test";
import { Crust, snapshot } from "crustjs";
import { help } from "crustjs/extensions";
import { buildCommandDocumentation } from "crustjs/tooling";

import { render } from "./skill";

test("render writes the cli as a skill", async () => {
  const app = new Crust("app", { description: "does things" })
    .extend(help())
    .command("one", { description: "does one thing" }, (one) =>
      one
        .args({ name: "file", type: "string", required: true, description: "the file" }, { name: "more", type: "string" })
        .flags({ all: { type: "boolean", description: "all of it" }, quiet: { type: "boolean" } })
        .action(() => {})
        .command("sub", { description: "does a part" }, (sub) => sub.action(() => {})),
    )
    .command("two", (two) => two.command("part", (part) => part.action(() => {})))
    .command("secret", { description: "not shown", hidden: true }, (secret) => secret.action(() => {}));
  expect(render(buildCommandDocumentation(await snapshot(app), ["app"]))).toBe(
    "---\nname: app\ndescription: does things. Use when asked to run app or one of its commands: app one, app two.\n---\n\n" +
      "# app\n\ndoes things\n\n## Commands\n\n" +
      "### `app one [--all] [--quiet] <file> [more] [SUBCOMMAND]`\n\ndoes one thing\n\n" +
      "- `<file>`: the file\n- `<more>`: \n- `--all`: all of it\n- `--quiet`: \n\n" +
      "### `app one sub`\n\ndoes a part\n\n" +
      "### `app two <SUBCOMMAND>`\n\n\n\n" +
      "### `app two part`\n\n\n",
  );
});

test("render writes a cli without about or commands", async () => {
  const app = new Crust("app").action(() => {});
  expect(render(buildCommandDocumentation(await snapshot(app), ["app"]))).toBe(
    "---\nname: app\ndescription: . Use when asked to run app or one of its commands: .\n---\n\n# app\n\n\n\n## Commands\n",
  );
});
