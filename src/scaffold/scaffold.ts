// `gg scaffold feature`: the document a new feature's specs start from, made from the
// feature template. It only ever creates files; what is already there is never overwritten.

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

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

/** The template of a feature's document, where `<arg>` stands for the feature's name. */
export const FEATURE_TEMPLATE = `# <arg>

brief summary of what <arg> does

## 1. requirements
- 1.1 <does something>

## 2. evals
- 2.1 checks that x happens

## 3. options
- 3.1 something optional
`;

/**
 * The document `gg scaffold feature <arg>` creates for `arg`, relative to the project root:
 * `specs/<arg>/<arg>.md`, in a directory of its own named after the feature. When `arg`
 * puts the feature in directories, the document is named after its last part.
 */
export function scaffoldFile(arg: string): string {
  return `specs/${arg}/${basename(arg)}.md`;
}

/** The content of the document `gg scaffold feature <arg>` creates for `arg`: the template, for `arg`. */
export function scaffoldContent(arg: string): string {
  return FEATURE_TEMPLATE.replaceAll("<arg>", arg);
}

/**
 * Scaffolds the new feature `arg` of the project in `root`: creates the document of its
 * specs. `arg` names the document under the specs, and may put it in directories there.
 * The document holds `content`: by default the feature template, for `arg`. Returns why it
 * failed, if it did.
 */
export function scaffold(root: string, arg: string, content = scaffoldContent(arg)): string | undefined {
  if (!arg.split("/").every((part) => /^[A-Za-z0-9_-]+$/.test(part))) {
    return `${JSON.stringify(arg)} is not a name to scaffold: use letters, digits, - and _, with / between directories`;
  }
  return create(root, scaffoldFile(arg), content);
}
