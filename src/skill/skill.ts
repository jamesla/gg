// `gg skill`: gg's command line as a skill in the agentskills.io format, so that an llm
// can use the cli. The skill is written from the cli definition, so it is always the
// application as it is now.

import type { CommandDocumentation } from "crustjs/tooling";

/** How a command is called: its path, its flags and arguments, then whether it has commands of its own. */
export function usage(command: CommandDocumentation): string {
  const flags = command.flags.filter((flag) => !flag.inherited).map((flag) => `[--${flag.name}]`);
  const args = command.args.map((arg) => (arg.required ? `<${arg.name}>` : `[${arg.name}]`));
  const commands = command.children.length === 0 ? [] : [args.length === 0 ? "<SUBCOMMAND>" : "[SUBCOMMAND]"];
  return [...command.path, ...flags, ...args, ...commands].join(" ");
}

/**
 * One command as a section of the skill: how it is called, what it does and what its
 * arguments and flags are, followed by its own commands. Hidden commands are not
 * documented, so they are left out.
 */
function section(command: CommandDocumentation): string {
  const args = command.args.map((arg) => [`<${arg.name}>`, arg.description] as const);
  const flags = command.flags.filter((flag) => !flag.inherited).map((flag) => [`--${flag.name}`, flag.description] as const);
  const options = [...args, ...flags].map(([name, description]) => `- \`${name}\`: ${description ?? ""}\n`);
  const listed = options.length === 0 ? "" : `\n${options.join("")}`;
  const commands = command.children.map(section).join("");
  return `\n### \`${usage(command)}\`\n\n${command.description ?? ""}\n${listed}${commands}`;
}

/** The skill: frontmatter naming and describing it, then a section per command. */
export function render(root: CommandDocumentation): string {
  const { name, children } = root;
  const about = root.description ?? "";
  const names = children.map((command) => command.path.join(" ")).join(", ");
  const description = `${about}. Use when asked to run ${name} or one of its commands: ${names}.`;
  const commands = children.map(section).join("");
  return `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\n${about}\n\n## Commands\n${commands}`;
}
