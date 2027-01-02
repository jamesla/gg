// `gg state rm`: removes one spec item from the lockfile.
// spec: cli-state-rm-rm-1.1, cli-state-rm-rm-1.2, cli-state-rm-rm-3.1.1, cli-state-state-1.4
import { readLock, writeLock } from "./lock.ts";

export function removeItem(root: string, file: string, number: string, path?: string): void {
  const entries = readLock(root);
  const matches = entries.filter(
    (e) => e.specFile === file && e.specNumber === number && (path === undefined || e.specPath === path),
  );
  if (matches.length === 0) {
    throw new Error(`specs.lock has no entry for ${file} ${number}${path === undefined ? "" : ` under '${path}'`}`);
  }
  if (matches.length > 1) {
    const paths = matches.map((m) => `'${m.specPath}'`).join(" or ");
    throw new Error(`${file} repeats ${number}; name the one to remove with --path: ${paths}`);
  }
  writeLock(
    root,
    entries.filter((e) => e !== matches[0]),
  );
}
