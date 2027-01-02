// How gg runs itself, or the bun it bundles, as a child process: compiled or from src alike.
// spec: cli-test-test-1.2
export function isCompiled(main: string = Bun.main): boolean {
  return main.startsWith("/$bunfs/") || main.includes("~BUN");
}

/** The command that runs gg again. */
export function selfCommand(main: string = Bun.main, execPath: string = process.execPath): string[] {
  return isCompiled(main) ? [execPath] : [execPath, main];
}

/** The command that runs the bun gg bundles, so projects need no bun of their own. */
export function bunCommand(execPath: string = process.execPath): string[] {
  return [execPath];
}

/** The environment that makes gg's executable act as bun. */
export function bunEnv(env: Record<string, string | undefined> = process.env): Record<string, string> {
  return { ...(env as Record<string, string>), BUN_BE_BUN: "1" };
}

const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

/**
 * Exported bash functions that put this gg, and the bun it bundles, on an eval agent's command line,
 * with no wrapper files written. spec: cli-test-test-1.1, cli-test-test-1.2
 */
export function selfShellEnv(main: string = Bun.main, execPath: string = process.execPath): Record<string, string> {
  const gg = selfCommand(main, execPath).map(quote).join(" ");
  return {
    "BASH_FUNC_gg%%": `() { ${gg} "$@"; }`,
    "BASH_FUNC_bun%%": `() { BUN_BE_BUN=1 ${quote(execPath)} "$@"; }`,
  };
}
