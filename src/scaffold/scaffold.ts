// `gg scaffold feature <arg>`: a new feature spec at ./specs/<arg>/<arg>.md from ./feature.tpl.
// spec: cli-scaffold-feature-feature-1.1, cli-scaffold-feature-feature-1.2
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FEATURE } from "../templates/templates.ts";

export function scaffoldFeature(root: string, name: string): string {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) {
    throw new Error(`"${name}" is not a feature name: use lowercase letters, digits and dashes`);
  }
  const file = join("specs", name, `${name}.md`);
  const full = join(root, file);
  if (existsSync(full)) throw new Error(`${file} already exists`);
  mkdirSync(join(root, "specs", name), { recursive: true });
  writeFileSync(full, FEATURE.replaceAll("<arg>", name));
  return file;
}
