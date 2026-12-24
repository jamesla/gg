//! `gg skill`: gg's command line as a skill in the agentskills.io format, so that an llm
//! can use the cli. The skill is written from the cli definition, so it is always the
//! application as it is now.

use usage::{Spec, SpecCommand};

/// One command as a section of the skill: how it is called, what it does and what its
/// arguments and flags are, followed by its own commands. Hidden commands are left out.
fn command(bin: &str, cmd: &SpecCommand) -> String {
    if cmd.hide {
        return String::new();
    }
    let mut section = format!("\n### `{bin} {}`\n\n{}\n", cmd.usage, cmd.help.as_deref().unwrap_or_default());
    let args = cmd.args.iter().map(|arg| (arg.usage(), arg.help.as_deref()));
    let flags = cmd.flags.iter().map(|flag| (flag.usage(), flag.help.as_deref()));
    let options: Vec<String> = args
        .chain(flags)
        .map(|(usage, help)| format!("- `{usage}`: {}\n", help.unwrap_or_default()))
        .collect();
    if !options.is_empty() {
        section.push_str(&format!("\n{}", options.concat()));
    }
    let commands: Vec<String> = cmd.subcommands.values().map(|sub| command(bin, sub)).collect();
    section + &commands.concat()
}

/// The skill: frontmatter naming and describing it, then a section per command.
pub fn render(spec: &Spec) -> String {
    let about = spec.about.as_deref().unwrap_or_default();
    let visible = spec.cmd.subcommands.values().filter(|cmd| !cmd.hide);
    let names: Vec<String> = visible.map(|cmd| format!("{} {}", spec.bin, cmd.name)).collect();
    let commands: Vec<String> = spec.cmd.subcommands.values().map(|cmd| command(&spec.bin, cmd)).collect();
    format!(
        "---\nname: {name}\ndescription: {about}. Use when asked to run {name} or one of its commands: {names}.\n---\n\n\
         # {name}\n\n{about}\n\n## Commands\n{commands}",
        name = spec.name,
        names = names.join(", "),
        commands = commands.concat(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const SPEC: &str = r#"
name "app"
bin "app"
about "does things"
cmd "one" help="does one thing" {
    arg "<file>" help="the file"
    flag "--all" help="all of it"
    flag "--quiet"
    cmd "sub" help="does a part"
}
cmd "two"
cmd "secret" hide=#true help="not shown"
"#;

    #[test]
    fn render_writes_the_cli_as_a_skill() {
        let spec: Spec = SPEC.parse().unwrap();
        assert_eq!(
            render(&spec),
            "---\nname: app\ndescription: does things. Use when asked to run app or one of its commands: app one, app two.\n---\n\n\
             # app\n\ndoes things\n\n## Commands\n\n\
             ### `app one [--all] [--quiet] <file> [SUBCOMMAND]`\n\ndoes one thing\n\n\
             - `<file>`: the file\n- `--all`: all of it\n- `--quiet`: \n\n\
             ### `app one sub`\n\ndoes a part\n\n\
             ### `app two`\n\n\n"
        );
    }

    #[test]
    fn render_writes_a_cli_without_about_or_commands() {
        let spec: Spec = "name \"app\"\nbin \"app\"".parse().unwrap();
        assert_eq!(
            render(&spec),
            "---\nname: app\ndescription: . Use when asked to run app or one of its commands: .\n---\n\n# app\n\n\n\n## Commands\n"
        );
    }
}
