// `gg scaffold`: the document a new feature's specs start from. It only ever creates
// files; what is already there is never overwritten.

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { reason } from "../state/lock";

/** Creates the file `file` of the project with `content`, and the directories it is in. Returns why it could not. */
export function create(root: string, file: string, content: string): string | undefined {
  const path = join(root, file);
  if (existsSync(path)) {
    return `${file} already exists`;
  }
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
    return undefined;
  } catch (thrown) {
    return `cannot create ${file}: ${reason(thrown)}`;
  }
}

/** The document `gg scaffold <arg>` creates for `arg`, relative to the project root. */
export function scaffoldFile(arg: string): string {
  return `specs/${arg}.md`;
}

/** The content of the document `gg scaffold <arg>` creates for `arg`: a spec to fill in. */
export function scaffoldContent(arg: string): string {
  return `# ${arg}\n\nbrief summary of what ${arg} does\n\n## 1. requirements\n- 1.1 <does something>\n- 1.2 <does something else>\n`;
}

/**
 * Scaffolds the new feature `arg` of the project in `root`: creates the document of its
 * specs. `arg` names the document under the specs, and may put it in directories there.
 * Returns why it failed, if it did.
 */
export function scaffold(root: string, arg: string): string | undefined {
  if (!arg.split("/").every((part) => /^[A-Za-z0-9_-]+$/.test(part))) {
    return `${JSON.stringify(arg)} is not a name to scaffold: use letters, digits, - and _, with / between directories`;
  }
  return create(root, scaffoldFile(arg), scaffoldContent(arg));
}
