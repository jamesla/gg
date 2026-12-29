// `gg --version`: the version of gg, as its package.json holds it when gg is built.
// spec: cli-version-version-1.1, cli-version-version-3.1

import manifest from "../../package.json" with { type: "text" };

/** The version of a package, as its package.json, `text`, holds it: none when it holds none. */
export function versionOf(text: string): string {
  const parsed = JSON.parse(text) as { version?: unknown } | null;
  return typeof parsed?.version === "string" ? parsed.version : "0.0.0";
}

/** The version of gg. */
export const VERSION: string = versionOf(manifest as unknown as string);
