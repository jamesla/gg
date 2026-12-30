// The hooks of the project. The pi agent gg runs works under them, and claude runs them as
// `gg hook <name>` with the hook's input, as json, on stdin. A hook that returns a reason
// blocks what the agent was about to do, and the reason tells the agent why.

import { chmodSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, type Stats, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve as absolute, sep } from "node:path";

import { schemaErrors } from "../plan/fixes";
import { read, reason } from "../state/lock";

/** Directories of the project claude may never write to. */
const NEVER = ["specs"];
/** Directories of the project only the generate skill may write to. */
const GENERATE_ONLY = ["tests/bdd", "src"];
/** The skill that may write to the `GENERATE_ONLY` directories. */
const SKILL = "generate";

type Json = Record<string, any>;

/** The json object a text holds, or an empty one. */
function object(text: string): Json {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null ? value : {};
  } catch {
    return {};
  }
}

/**
 * The path without its `.` and `..` parts and, as far as it exists, without symlinks, so
 * that two ways of naming one file come out the same.
 */
export function resolve(path: string): string {
  const normal = absolute(path);
  for (let ancestor = normal; ; ancestor = dirname(ancestor)) {
    try {
      return absolute(realpathSync(ancestor), relative(ancestor, normal));
    } catch {
      // The root always exists, so the walk ends before it runs out of ancestors.
    }
  }
}

/** The texts a message's content holds, leaving out tool calls and their results. */
export function texts(content: unknown): string[] {
  if (typeof content === "string") {
    return [content];
  }
  if (!Array.isArray(content)) {
    return [];
  }
  return content.filter((block) => block?.type === "text" && typeof block.text === "string").map((block) => block.text);
}

/**
 * True when the transcript entry starts the generate skill: the user ran it as a slash
 * command, or claude started it with its Skill tool.
 */
export function invokesGenerate(entry: Json): boolean {
  const content: unknown = entry.message?.content;
  if (entry.type === "user") {
    return texts(content).some((text) => text.includes(`<command-name>/${SKILL}</command-name>`));
  }
  if (entry.type === "assistant" && Array.isArray(content)) {
    return content.some((block) => block?.type === "tool_use" && block.name === "Skill" && block.input?.skill === SKILL);
  }
  return false;
}

/** True when the generate skill was started in the session the transcript file records. */
export function inGenerateSkill(transcript: unknown): boolean {
  const recorded = typeof transcript === "string" ? (read(transcript) ?? "") : "";
  return recorded.split("\n").some((line) => invokesGenerate(object(line)));
}

/** The first of the project directories `dirs` that holds `path`, resolved from the project directory `root`. */
export function holding(root: string, path: string, dirs: string[]): string | undefined {
  const target = resolve(absolute(root, path));
  return dirs.find((dir) => {
    const protectedDir = resolve(absolute(root, dir));
    return target === protectedDir || target.startsWith(protectedDir + sep);
  });
}

/** The tools of the pi agent that write the file their `path` names. */
const AGENT_WRITES = ["write", "edit"];

/** The project directories the pi agent may not write to while it runs the generate skill. */
export const GENERATE_PROTECTS = NEVER;
/** The project directories the pi agent may not write to while it runs the plan skill. */
export const PLAN_PROTECTS = ["specs", "src", "test", "tests"];
/** The project directories the pi agent may not write to while it runs the bdd skill: it writes the bdds, in `tests/bdd`. */
export const BDD_PROTECTS = ["specs", "src", "test"];

/**
 * The hook of the pi agent gg runs, run before each of its tool calls: the agent may not
 * write to the project directories `protects`. `root` is the project directory the agent
 * works in. Returns why the call is blocked, if it is.
 */
export function agentWrites(root: string, protects: string[], tool: string, input: unknown): string | undefined {
  if (tool === "bash") {
    return bashWrites(root, protects, (input as Json | undefined)?.command);
  }
  const path: unknown = (input as Json | undefined)?.path;
  if (!AGENT_WRITES.includes(tool) || typeof path !== "string" || path === "") {
    return undefined;
  }
  const blocked = holding(root, path, protects);
  return blocked === undefined ? undefined : `${blocked}/ is protected: the agent may not write to it`;
}

/**
 * What in a shell command writes, or may write, files: a redirection of its output, a program
 * that writes, moves or removes files, an in-place edit, or a git command that changes the
 * working tree.
 */
const SHELL_WRITES =
  /(?:^|[^<2&>])>|\b(?:rm|rmdir|mv|cp|tee|touch|truncate|ln|chmod|chown|mkdir|install|dd|patch|unlink|rsync)\b|\b(?:sed|perl)\b[^|;&]*\s-[a-zA-Z]*i|\bgit\s+(?:checkout|restore|rm|mv|clean|reset|stash|apply|am|pull|merge|rebase|switch)\b/;

/**
 * Why the agent's shell command `command` is blocked, if it is: it writes, or may write, and
 * names a path in a protected directory, e.g. `echo x > specs/a.md` or `rm -rf specs`.
 * spec: cli-apply-apply-1.3
 */
export function bashWrites(root: string, protects: string[], command: unknown): string | undefined {
  if (typeof command !== "string" || !SHELL_WRITES.test(command)) {
    return undefined;
  }
  for (const word of command.split(/[\s;&|<>()'"`=]+/)) {
    const blocked = word === "" ? undefined : holding(root, word, protects);
    if (blocked !== undefined) {
      return `${blocked}/ is protected: the agent may not write to it`;
    }
  }
  return undefined;
}

/** A file or directory of a protected directory, as it was: its mode and, for a file, its content. */
interface Kept {
  mode: number;
  content?: Buffer;
}

/** The protected directories of a project as they were, by the absolute path of each file and directory in them. */
export type Snapshot = Map<string, Kept>;

/** What is at `path`, if anything is, without following a symlink. */
function statOf(path: string): Stats | undefined {
  try {
    return lstatSync(path);
  } catch {
    return undefined;
  }
}

/** Keeps each directory and file under `path` in `kept`; symlinks and other kinds of file are not kept. */
function keep(path: string, kept: Snapshot): void {
  const stat = statOf(path);
  if (stat?.isDirectory()) {
    kept.set(path, { mode: stat.mode });
    for (const name of readdirSync(path)) {
      keep(join(path, name), kept);
    }
  } else if (stat?.isFile()) {
    kept.set(path, { mode: stat.mode, content: readFileSync(path) });
  }
}

/**
 * The project directories `dirs` of the project `root` as they are now, so that whatever is
 * later written to them can be reverted. spec: cli-apply-apply-1.3
 */
export function snapshot(root: string, dirs: string[]): Snapshot {
  const kept: Snapshot = new Map();
  for (const dir of dirs) {
    keep(absolute(root, dir), kept);
  }
  return kept;
}

/** Removes what is under `path` and was not there, as it was, when `before` was taken, noting each path in `changed`. */
function removeAdded(path: string, before: Snapshot, changed: Set<string>): void {
  const stat = statOf(path);
  if (stat === undefined) {
    return;
  }
  const was = before.get(path);
  const same = was !== undefined && (was.content === undefined ? stat.isDirectory() : stat.isFile());
  if (!same) {
    rmSync(path, { recursive: true, force: true });
    changed.add(path);
    return;
  }
  if (stat.isDirectory()) {
    for (const name of readdirSync(path)) {
      removeAdded(join(path, name), before, changed);
    }
  }
}

/**
 * Reverts whatever was written to the project directories `dirs` of the project `root` since
 * `before` was taken, however it was written: directories are given back their mode, what
 * was added is removed, and each file that was changed or removed is written back as it was.
 * Returns the paths it reverted, relative to `root`, sorted. spec: cli-apply-apply-1.3
 */
export function restore(root: string, dirs: string[], before: Snapshot): string[] {
  const changed = new Set<string>();
  const kept = [...before].sort(([a], [b]) => a.length - b.length);
  // Directories first, parents before children, so that their files can be written back.
  for (const [path, { mode, content }] of kept) {
    if (content !== undefined) {
      continue;
    }
    const stat = statOf(path);
    if (stat !== undefined && !stat.isDirectory()) {
      rmSync(path, { recursive: true, force: true });
    }
    if (stat === undefined || !stat.isDirectory() || stat.mode !== mode) {
      mkdirSync(path, { recursive: true });
      chmodSync(path, mode);
      changed.add(path);
    }
  }
  for (const dir of dirs) {
    removeAdded(absolute(root, dir), before, changed);
  }
  for (const [path, { mode, content }] of kept) {
    if (content === undefined) {
      continue;
    }
    const stat = statOf(path);
    if (stat === undefined || stat.mode !== mode || !readFileSync(path).equals(content)) {
      if (stat !== undefined && (stat.mode & 0o200) === 0) {
        chmodSync(path, stat.mode | 0o200);
      }
      writeFileSync(path, content);
      chmodSync(path, mode);
      changed.add(path);
    }
  }
  return [...changed].map((path) => relative(root, path)).sort();
}

/**
 * The PreToolUse hook restricting where claude may write. `input` is the hook's input and
 * `projectDir` the project directory claude names in its environment; without it, the
 * directory the input says claude works in. Returns why the write is blocked, if it is.
 */
export function preventWrites(input: string, projectDir: string | undefined): string | undefined {
  const data = object(input);
  const path: unknown = data.tool_input?.file_path ?? data.tool_input?.notebook_path;
  if (typeof path !== "string" || path === "") {
    return undefined;
  }
  const root = projectDir ?? (typeof data.cwd === "string" ? data.cwd : ".");
  const never = holding(root, path, NEVER);
  if (never) {
    return `${never}/ is protected: claude may not write to it`;
  }
  const generated = holding(root, path, GENERATE_ONLY);
  if (generated && !inGenerateSkill(data.transcript_path)) {
    return `${generated}/ is protected: only the generate skill may write to it`;
  }
  return undefined;
}

/**
 * The hook of the plan skill: its output, the agent's final message, has to match the
 * schema of plan's output. Returns why the output is rejected, if it is.
 */
export function planRejects(message: string): string | undefined {
  let errors: string[];
  try {
    errors = schemaErrors(JSON.parse(message));
  } catch (thrown) {
    errors = [`output is not json: ${reason(thrown)}`];
  }
  if (errors.length === 0) {
    return undefined;
  }
  const listed = errors.map((error) => `\n- ${error}`).join("");
  return `plan output must be only a JSON array matching the plan skill's schema.json, with no other text and no code fence:${listed}`;
}

/**
 * The Stop hook of the plan skill, as claude runs it: `input` is the hook's input, which
 * holds claude's final message. Returns why the output is blocked, if it is.
 */
export function planOutput(input: string): string | undefined {
  const message: unknown = object(input).last_assistant_message;
  return typeof message === "string" ? planRejects(message) : undefined;
}
