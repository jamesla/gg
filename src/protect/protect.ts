// Keeps gg's agents from writing what they must not: ./specs, and the lockfile.
// spec: cli-apply-apply-1.8, cli-plan-plan-1.3
import { chmodSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type Restore = () => void;

/** Makes every file and directory under `dir` read-only; the returned function restores them. */
export function readOnly(dir: string): Restore {
  const modes: [string, number][] = [];
  const walk = (path: string): void => {
    const stat = statSync(path);
    modes.push([path, stat.mode & 0o7777]);
    if (stat.isDirectory()) for (const name of readdirSync(path)) walk(join(path, name));
  };
  if (existsSync(dir)) walk(dir);
  for (const [path, mode] of modes) chmodSync(path, mode & ~0o222);
  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    for (const [path, mode] of [...modes].reverse()) if (existsSync(path)) chmodSync(path, mode);
  };
  process.once("exit", restore);
  return restore;
}

/** Notes a file's content; the returned function puts it back, whatever was done to it since. */
export function keep(file: string): Restore {
  const content = existsSync(file) ? readFileSync(file) : undefined;
  return () => {
    if (content === undefined) rmSync(file, { force: true });
    else writeFileSync(file, content);
  };
}
