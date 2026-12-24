use std::io::{BufRead, BufReader, Read, Write};
use std::path::Path;
use std::process::{Command, Stdio};

use serde_json::Value;

mod hook;
mod lint;
mod lock;
mod project;
mod skill;

/// CLI definition in usage spec format (https://usage.jdx.dev).
const SPEC: &str = r#"
name "gg"
bin "gg"
about "spec driven development tool"

cmd "generate" help="generates the project's src from its specs with the claude generate skill; refuses while specs are added or modified since they passed lint" {
    flag "--force" help="generates even if specs are added or modified since they passed lint"
    flag "--verbose" help="logs all output: also what claude does and thinks, as it happens"
}
cmd "init" help="initialises a new gg project: creates the specs in specs/specs.md and copies the generate and lint skills into claude/skills"
cmd "lint" help="lints the specs with the claude lint skill and lets you accept or reject each fix" {
    flag "--fix" help="runs the fixing workflow: accept or reject each fix, accepted fixes are applied"
    flag "--verbose" help="logs all output: also what claude says, does and thinks, as it happens"
}
cmd "scaffold" help="scaffolds a new feature: creates the document specs/<arg>.md to write the feature's specs in" {
    arg "<arg>" help="name of the feature: letters, digits, - and _, with / between directories"
    cmd "feature" help="scaffolds a new feature, as `gg scaffold <arg>` does" {
        arg "<arg>" help="name of the feature: letters, digits, - and _, with / between directories"
    }
}
cmd "skill" help="outputs gg's command line as a skill, for an llm to use gg"
cmd "state" help="manages the state of the specs: the lockfile specs.lock" {
    cmd "add" help="adds a spec to the lockfile, as the spec is now" {
        arg "<spec-file>" help="path of the spec file, relative to the project root"
        arg "<spec-number>" help="number of the item within the file"
    }
    cmd "rm" help="removes a spec from the lockfile" {
        arg "<spec-file>" help="path of the spec file, relative to the project root"
        arg "<spec-number>" help="number of the item within the file"
    }
    cmd "show" help="shows the state of the specs next to the lockfile as a table: the added and modified specs, then a summary" {
        flag "--all" help="also shows the unchanged specs"
    }
}
cmd "hook" hide=#true help="runs a claude hook of the project on the hook input on stdin" {
    cmd "prevent-writes" help="blocks claude from writing where it may not"
    cmd "lint-output" help="blocks output of the lint skill that does not match its schema"
}
"#;

/// Environment variable naming the claude executable; config lives in the environment.
#[cfg(not(test))]
const CLAUDE_BIN_ENV: &str = "GG_CLAUDE_BIN";
const CLAUDE_BIN_DEFAULT: &str = "claude";
/// Environment variable naming the project directory, as claude sets it for its hooks.
#[cfg(not(test))]
const PROJECT_DIR_ENV: &str = "CLAUDE_PROJECT_DIR";

/// gg's config, which lives in the environment. What is not set has a default.
#[derive(Default)]
struct Env<'a> {
    /// The claude executable (see `GG_CLAUDE_BIN`).
    claude_bin: Option<&'a str>,
    /// The project directory claude runs a hook for (see `CLAUDE_PROJECT_DIR`).
    project_dir: Option<&'a str>,
}

const EXIT_OK: u8 = 0;
const EXIT_FAILURE: u8 = 1;
const EXIT_USAGE: u8 = 2;
/// The exit code with which a hook blocks what claude was about to do.
const EXIT_BLOCK: u8 = 2;

/// What claude is doing, as the running log names it.
#[derive(Clone, Copy, PartialEq)]
enum Activity {
    Thinking,
    Reading,
    Searching,
    Writing,
    Calling,
}

impl Activity {
    /// The activity a call of the tool `name` is.
    fn of_tool(name: &str) -> Self {
        match name {
            "Read" => Activity::Reading,
            "Grep" | "Glob" => Activity::Searching,
            "Edit" | "Write" | "NotebookEdit" => Activity::Writing,
            _ => Activity::Calling,
        }
    }

    /// The activity done `n` times, e.g. "reading 5 files".
    fn describe(self, n: usize) -> String {
        let s = if n == 1 { "" } else { "s" };
        match self {
            Activity::Thinking => "thinking".to_string(),
            Activity::Reading => format!("reading {n} file{s}"),
            Activity::Searching => format!("searching for {n} pattern{s}"),
            Activity::Writing => format!("writing {n} file{s}"),
            Activity::Calling => format!("calling {n} tool{s}"),
        }
    }
}

/// How claude's output is shown on stdout while claude runs.
#[derive(Clone, Copy, PartialEq)]
enum Show {
    /// Not at all: it is only collected.
    Nothing,
    /// As claude writes it.
    Text,
    /// Each thing claude says as a point, e.g. `⏺ All 42 scenarios pass.`, and the summary
    /// claude ends with, e.g. `Generate: success. ...`, after a blank line.
    Points,
}

/// What a point starts with.
const POINT: &str = "⏺";
/// What the summary the generate skill ends with starts with.
const SUMMARY: &str = "Generate: ";

/// The name of the tool that runs a command, which the running log shows.
const BASH: &str = "Bash";
/// Shown in place of a command the running log cannot read.
const UNKNOWN_COMMAND: &str = "...";

/// A command as the running log shows it: in full, never truncated, on one line.
fn one_line(command: &str) -> String {
    let words: Vec<&str> = command.split_whitespace().collect();
    if words.is_empty() {
        return UNKNOWN_COMMAND.to_string();
    }
    words.join(" ")
}

/// Turns claude's `stream-json` events back into plain text, written as it arrives:
/// claude's output goes to `out`, its tool calls and thinking go to `err` as a running
/// log kept minimal: one line per command claude runs, e.g. `bash(git diff --stat) ...`,
/// and one per run of one other activity, e.g. `reading 2 files ...`.
struct Stream<'a> {
    /// How claude's output is shown on `out`.
    show: Show,
    /// False to keep claude's tool calls and thinking off `err`.
    verbose: bool,
    /// What claude is saying that is not shown yet: a point is shown once it is whole.
    point: String,
    out: &'a mut dyn Write,
    err: &'a mut dyn Write,
    /// Last byte written to `out`, to know whether we are at the start of a line.
    last: Option<u8>,
    /// The activity on the log line on `err` that has not been ended yet, with how many
    /// times in a row it has happened.
    log: Option<(Activity, usize)>,
    /// The input, as the json received so far, of a command not yet on the log.
    bash: Option<String>,
    /// Set when claude's final result event reports an error.
    failed: bool,
    /// Claude's output so far.
    text: String,
    /// Claude's final message, from its result event.
    result: Option<String>,
}

impl<'a> Stream<'a> {
    fn new(show: Show, verbose: bool, out: &'a mut dyn Write, err: &'a mut dyn Write) -> Self {
        Stream {
            show,
            verbose,
            point: String::new(),
            out,
            err,
            last: None,
            log: None,
            bash: None,
            failed: false,
            text: String::new(),
            result: None,
        }
    }

    /// Writes progress (tool calls, thinking) to `err` straight away.
    fn progress(&mut self, text: &str) {
        if !self.verbose {
            return;
        }
        let _ = self.err.write_all(text.as_bytes());
        let _ = self.err.flush();
    }

    /// Adds an activity to the running log. An activity repeated straight away is counted
    /// on the open log line, written again from its start (it only ever grows), so a
    /// terminal shows one line that keeps up. Any other activity starts a new line.
    fn log(&mut self, activity: Activity) {
        self.end_bash();
        let n = match self.log {
            // Thinking is not counted: the line already says it.
            Some((Activity::Thinking, _)) if activity == Activity::Thinking => return,
            Some((open, n)) if open == activity => n + 1,
            _ => {
                self.end_log();
                1
            }
        };
        let start = if n == 1 { "" } else { "\r" };
        self.log = Some((activity, n));
        self.progress(&format!("{start}{} ...", activity.describe(n)));
    }

    /// Ends the open log line, if any.
    fn end_log(&mut self) {
        if self.log.take().is_some() {
            self.progress("\n");
        }
    }

    /// Logs the command whose input has been arriving, if any, on a line of its own.
    fn end_bash(&mut self) {
        if let Some(input) = self.bash.take() {
            self.end_log();
            let input: Value = serde_json::from_str(&input).unwrap_or_default();
            let command = input["command"].as_str().unwrap_or_default();
            self.progress(&format!("bash({}) ...\n", one_line(command)));
        }
    }

    /// Ends the log and claude's output once claude is done.
    fn end(&mut self) {
        self.end_point();
        self.end_bash();
        self.end_log();
        self.end_line();
    }

    fn print(&mut self, text: &str) {
        if let Some(&last) = text.as_bytes().last() {
            self.end_bash();
            self.end_log();
            if self.show != Show::Nothing {
                let _ = self.out.write_all(text.as_bytes());
                let _ = self.out.flush();
            }
            self.text.push_str(text);
            self.last = Some(last);
        }
    }

    /// Shows what claude says: straight away, or as a point once the point is whole.
    fn say(&mut self, text: &str) {
        if self.show == Show::Points {
            self.point.push_str(text);
        } else {
            self.print(text);
        }
    }

    /// Shows the point claude has been saying, if any, now that it is whole. A last line
    /// that is the summary is shown apart from the points, after a blank line.
    fn end_point(&mut self) {
        let point = std::mem::take(&mut self.point);
        let point = point.trim();
        let last = point.rfind('\n').map_or(0, |at| at + 1);
        let at = if point[last..].starts_with(SUMMARY) { last } else { point.len() };
        let (said, summary) = (point[..at].trim_end(), &point[at..]);
        if !said.is_empty() {
            self.print(&format!("{POINT} {said}\n"));
        }
        if !summary.is_empty() {
            self.print(&format!("\n{summary}\n"));
        }
    }

    /// Starts a new block of claude's text: after earlier output, it is a new paragraph.
    fn paragraph(&mut self) {
        if self.show != Show::Points && self.last.is_some() {
            self.end_line();
            self.print("\n");
        }
    }

    fn end_line(&mut self) {
        if self.last.is_some_and(|b| b != b'\n') {
            self.print("\n");
        }
    }

    /// Handles one line of claude's stdout.
    fn line(&mut self, line: &str) {
        if line.trim().is_empty() {
            return;
        }
        let event = match serde_json::from_str::<Value>(line) {
            Ok(event) if event.is_object() => event,
            // Not an event: pass it through so nothing is silently lost.
            _ => {
                self.end_point();
                self.end_line();
                self.print(line);
                self.print("\n");
                return;
            }
        };
        match event["type"].as_str() {
            Some("stream_event") => self.stream_event(&event["event"]),
            Some("result") => {
                if event["is_error"] == true {
                    self.failed = true;
                }
                self.end_point();
                if let Some(result) = event["result"].as_str() {
                    // Nothing was streamed: fall back to the final result text.
                    if self.last.is_none() {
                        self.say(result);
                        self.end_point();
                    }
                    self.result = Some(result.to_string());
                }
            }
            _ => {}
        }
    }

    fn stream_event(&mut self, event: &Value) {
        // Anything but more of what claude is saying ends the point it was saying.
        if event["type"] != "content_block_delta" {
            self.end_point();
        }
        match event["type"].as_str() {
            Some("content_block_start") if event["content_block"]["type"] == "text" => self.paragraph(),
            Some("content_block_delta") if event["delta"]["type"] == "text_delta" => {
                if let Some(text) = event["delta"]["text"].as_str() {
                    self.say(text);
                }
            }
            Some("content_block_start") if event["content_block"]["type"] == "tool_use" => {
                match event["content_block"]["name"].as_str().unwrap_or_default() {
                    // The command is in the call's input, which arrives next.
                    BASH => {
                        self.end_bash();
                        self.bash = Some(String::new());
                    }
                    name => self.log(Activity::of_tool(name)),
                }
            }
            Some("content_block_delta") if event["delta"]["type"] == "input_json_delta" => {
                let json = event["delta"]["partial_json"].as_str().unwrap_or_default();
                if let Some(input) = self.bash.as_mut() {
                    input.push_str(json);
                }
            }
            Some("content_block_stop") => self.end_bash(),
            Some("content_block_start") if event["content_block"]["type"] == "thinking" => {
                self.log(Activity::Thinking);
            }
            _ => {}
        }
    }
}

/// Runs a claude skill non-interactively in the project directory `dir`. Claude's output
/// is shown as `show` says. With `verbose`, claude's tool calls and thinking are logged as
/// they happen and claude writes to gg's stderr; without, what claude writes to its stderr
/// is only shown when it fails. Returns claude's exit code, or a failure code if claude reports an error, and
/// claude's final message, or all of its output when it did not report one.
fn claude_skill(
    claude_bin: &str,
    skill: &str,
    dir: &Path,
    (show, verbose): (Show, bool),
    out: &mut dyn Write,
    err: &mut dyn Write,
) -> (u8, String) {
    let spawned = Command::new(claude_bin)
        .args(["-p", &format!("/{skill}")])
        .args([
            "--output-format",
            "stream-json",
            "--verbose",
            "--include-partial-messages",
        ])
        // Non interactive: claude must not read gg's stdin as extra prompt text.
        .current_dir(dir)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(if verbose { Stdio::inherit() } else { Stdio::piped() })
        .spawn();
    let mut child = match spawned {
        Ok(child) => child,
        Err(e) => {
            let _ = writeln!(err, "gg: failed to run {claude_bin}: {e}");
            return (EXIT_FAILURE, String::new());
        }
    };

    // Read aside, so that claude is never held up writing to a stderr nobody reads.
    let quiet = child.stderr.take().map(|mut stderr| {
        std::thread::spawn(move || {
            let mut text = Vec::new();
            let _ = stderr.read_to_end(&mut text);
            text
        })
    });

    let mut stream = Stream::new(show, verbose, out, err);
    let lines = child
        .stdout
        .take()
        .into_iter()
        .flat_map(|stdout| BufReader::new(stdout).split(b'\n').map_while(Result::ok));
    for line in lines {
        stream.line(&String::from_utf8_lossy(&line));
    }
    stream.end();

    let code = child
        .wait()
        .ok()
        .and_then(|status| status.code())
        .and_then(|code| u8::try_from(code).ok())
        .unwrap_or(EXIT_FAILURE);
    let code = if code == EXIT_OK && stream.failed {
        EXIT_FAILURE
    } else {
        code
    };
    let (result, text) = (stream.result, stream.text);
    let quiet = quiet.and_then(|reader| reader.join().ok()).unwrap_or_default();
    if code != EXIT_OK {
        let _ = err.write_all(&quiet);
    }
    (code, result.unwrap_or(text))
}

/// Waits for the user to press y or n. Other keys are ignored; end of input means no.
fn confirm(input: &mut dyn Read) -> bool {
    let mut key = [0u8];
    loop {
        match input.read(&mut key) {
            Ok(1) => match key[0].to_ascii_lowercase() {
                b'y' => return true,
                b'n' => return false,
                _ => {}
            },
            _ => return false,
        }
    }
}

/// The content of the fix's file under `root`, when it is inside the project and readable.
fn content(fix: &lint::Fix, root: &Path) -> Option<String> {
    fix.is_safe().then(|| std::fs::read_to_string(root.join(&fix.file)).ok()).flatten()
}

/// Applies a fix to its file under `root`, whose `content` was read, without claude.
/// Returns false when it does not apply.
fn apply(fix: &lint::Fix, root: &Path, content: Option<&str>) -> bool {
    content
        .and_then(|content| fix.apply(content))
        .is_some_and(|content| std::fs::write(root.join(&fix.file), content).is_ok())
}

/// Shows the fixes one at a time, asking the user to accept (y) or reject (n) each. The
/// offending line is read from the fix's file under `root`, and accepted fixes are applied
/// to it. Returns the answer to each fix: `Some(true)` when it was accepted and applied,
/// `Some(false)` when it was rejected and `None` when it was accepted but does not apply.
fn review(
    fixes: &[lint::Fix],
    root: &Path,
    input: &mut dyn Read,
    out: &mut dyn Write,
    err: &mut dyn Write,
) -> Vec<Option<bool>> {
    let mut answers = Vec::new();
    for fix in fixes {
        let content = content(fix, root);
        let offending = content.as_deref().and_then(|content| fix.offending(content));
        let _ = write!(out, "\n{}\n{}", fix.show(offending), lint::PROMPT);
        let _ = out.flush();
        if !confirm(input) {
            answers.push(Some(false));
        } else if apply(fix, root, content.as_deref()) {
            answers.push(Some(true));
        } else {
            let _ = writeln!(err, "gg: fix does not apply to {} {}", fix.file, fix.number);
            answers.push(None);
        }
    }
    answers
}

/// Updates the lockfile under `root` after lint, as `gg state add` and `gg state rm` do:
/// an item whose fix was accepted is added as it is now, so that it is unchanged next to
/// the lockfile, and an item whose fix was rejected, or which the fix deleted, is removed
/// when the lockfile holds it. Every item of `drift`, the items that had drifted when lint
/// ran, that no fix was suggested for passed lint and is added as well. Returns false when
/// the lockfile could not be updated.
fn lock(
    fixes: &[lint::Fix],
    answers: &[Option<bool>],
    drift: &[lock::Item],
    root: &Path,
    err: &mut dyn Write,
) -> bool {
    let mut changes = Vec::new();
    for (fix, answer) in fixes.iter().zip(answers) {
        let Some(accepted) = answer else { continue };
        let is = |item: &lock::Item, number: &str| item.file == fix.file && item.number == number;
        // The item as the accepted fix left it: under the number of the line replacing it.
        let number = lint::number_of(&fix.suggested).filter(|_| *accepted);
        let added = number.filter(|number| lock::snapshot(root).iter().any(|item| is(item, number)));
        let held = lock::entries(root).iter().any(|item| is(item, &fix.number));
        changes.extend((held && added != Some(fix.number.as_str())).then(|| lock::rm(root, &fix.file, &fix.number)));
        changes.extend(added.map(|number| lock::add(root, &fix.file, number)));
    }
    let suggested = |item: &lock::Item| fixes.iter().any(|fix| fix.file == item.file && fix.number == item.number);
    for item in drift.iter().filter(|item| !suggested(item)) {
        changes.push(lock::add(root, &item.file, &item.number));
    }
    let mut ok = true;
    for why in changes.into_iter().filter_map(Result::err) {
        let _ = writeln!(err, "gg: {why}");
        ok = false;
    }
    ok
}

/// Runs the lint skill and reads the fixes in its json output, then lets the user accept
/// or reject each one and updates the lockfile: for the fixes answered, and with every
/// drifted item that no fix was suggested for. Finally shows a
/// summary: how many fixes changed the specs, how many were rejected and how many items
/// had passed before, which lint ignored. With `verbose`, all of claude's output is logged
/// as well.
fn lint(
    claude_bin: &str,
    root: &Path,
    verbose: bool,
    input: &mut dyn Read,
    out: &mut dyn Write,
    err: &mut dyn Write,
) -> u8 {
    let (ignored, drift) = (lock::locked(root), lock::drift(root));
    let show = if verbose { Show::Text } else { Show::Nothing };
    let (code, text) = claude_skill(claude_bin, "lint", root, (show, verbose), out, err);
    if code != EXIT_OK {
        if !text.trim().is_empty() {
            let _ = writeln!(err, "{}", text.trim_end());
        }
        return code;
    }
    match lint::parse(&text) {
        Ok(fixes) => {
            let start = if fixes.is_empty() { lint::PASS } else { lint::INTRO };
            let _ = write!(out, "\n{start}");
            let answers = review(&fixes, root, input, out, err);
            let count = |answer: Option<bool>| answers.iter().filter(|given| **given == answer).count();
            let (changed, rejected, reviewed) = (count(Some(true)), count(Some(false)), count(None) == 0);
            let locked = lock(&fixes, &answers, &drift, root, err);
            let _ = write!(out, "\n{}", lint::summary(changed, rejected, ignored));
            if reviewed && locked { EXIT_OK } else { EXIT_FAILURE }
        }
        Err(e) => {
            let _ = writeln!(err, "gg: invalid lint output: {e}");
            EXIT_FAILURE
        }
    }
}

/// `gg generate`: runs the generate skill, unless specs have been added or modified since
/// they passed lint: gg then refuses to generate and advises to run lint first. With
/// `force` it generates even then. Each thing claude says is output as a point, and the
/// summary it ends with after them; with `verbose`, what claude does and thinks is logged
/// as well.
fn generate(
    claude_bin: &str,
    root: &Path,
    (force, verbose): (bool, bool),
    out: &mut dyn Write,
    err: &mut dyn Write,
) -> u8 {
    let drifted = if force { 0 } else { lock::drifted(root) };
    if drifted > 0 {
        let _ = writeln!(
            err,
            "gg: refusing to generate: {drifted} added or modified specs have not passed lint (see `gg state show`). Run `gg lint` first."
        );
        return EXIT_FAILURE;
    }
    claude_skill(claude_bin, "generate", root, (Show::Points, verbose), out, err).0
}

/// True when the command line has the flag `name`.
fn flag(parsed: &usage::parse::ParseOutput, name: &str) -> bool {
    parsed.flags.keys().any(|flag| flag.name == name)
}

/// The value of the argument `name` of the command line.
fn arg(parsed: &usage::parse::ParseOutput, name: &str) -> String {
    let named = parsed.args.iter().find(|(arg, _)| arg.name == name);
    named.map(|(_, value)| value.to_string()).unwrap_or_default()
}

/// Ends a command that changed the project's files without output, such as a `gg state`
/// command that changed the lockfile, saying on `err` why it failed.
fn state(changed: Result<(), String>, err: &mut dyn Write) -> u8 {
    match changed {
        Ok(()) => EXIT_OK,
        Err(why) => {
            let _ = writeln!(err, "gg: {why}");
            EXIT_FAILURE
        }
    }
}

/// Runs a claude hook on the hook input read from `input`. A hook that blocks tells claude
/// why on `err`.
fn hook(run: impl Fn(&str) -> Result<(), String>, input: &mut dyn Read, err: &mut dyn Write) -> u8 {
    let mut text = String::new();
    let _ = input.read_to_string(&mut text);
    match run(&text) {
        Ok(()) => EXIT_OK,
        Err(why) => {
            let _ = writeln!(err, "{why}");
            EXIT_BLOCK
        }
    }
}

/// Runs gg with the given argv, writing to the given streams, and returns the exit code.
/// `env` is gg's config; `root` is the project directory and `input` is where the user's
/// keypresses, or a hook's input, are read from.
fn run(
    spec_src: &str,
    args: &[String],
    env: &Env,
    root: &Path,
    input: &mut dyn Read,
    out: &mut dyn Write,
    err: &mut dyn Write,
) -> u8 {
    let spec: usage::Spec = match spec_src.parse() {
        Ok(spec) => spec,
        Err(e) => {
            let _ = writeln!(err, "gg: invalid cli spec: {e}");
            return EXIT_FAILURE;
        }
    };

    let parsed = match usage::parse(&spec, args) {
        Ok(parsed) => parsed,
        Err(e) => {
            let _ = writeln!(err, "gg: {e}");
            return EXIT_USAGE;
        }
    };

    let claude_bin = env.claude_bin.unwrap_or(CLAUDE_BIN_DEFAULT);
    match parsed.cmd.name.as_str() {
        "generate" => generate(claude_bin, root, (flag(&parsed, "force"), flag(&parsed, "verbose")), out, err),
        "skill" => {
            let _ = write!(out, "{}", skill::render(&spec));
            EXIT_OK
        }
        "init" => state(project::init(root), err),
        "scaffold" | "feature" => state(project::scaffold(root, &arg(&parsed, "arg")), err),
        "lint" => lint(claude_bin, root, flag(&parsed, "verbose"), input, out, err),
        "add" => state(lock::add(root, &arg(&parsed, "spec-file"), &arg(&parsed, "spec-number")), err),
        "rm" => state(lock::rm(root, &arg(&parsed, "spec-file"), &arg(&parsed, "spec-number")), err),
        "show" => {
            let _ = write!(out, "{}", lock::show(root, flag(&parsed, "all")));
            EXIT_OK
        }
        "prevent-writes" => hook(|input| hook::prevent_writes(input, env.project_dir), input, err),
        "lint-output" => hook(hook::lint_output, input, err),
        _ => {
            let help = usage::docs::cli::render_help(&spec, &parsed.cmd, false);
            let _ = writeln!(err, "{help}");
            EXIT_USAGE
        }
    }
}

/// Runs gg as the process does: in the current directory, on the process's own streams.
fn entry(args: &[String], env: &Env) -> u8 {
    run(
        SPEC,
        args,
        env,
        Path::new("."),
        &mut std::io::stdin().lock(),
        &mut std::io::stdout(),
        &mut std::io::stderr(),
    )
}

/// Only reads the process's arguments and environment; unit tests call `entry` instead.
#[cfg(not(test))]
fn main() -> std::process::ExitCode {
    let args: Vec<String> = std::env::args().collect();
    let claude_bin = std::env::var(CLAUDE_BIN_ENV).ok();
    let project_dir = std::env::var(PROJECT_DIR_ENV).ok();
    let env = Env {
        claude_bin: claude_bin.as_deref(),
        project_dir: project_dir.as_deref(),
    };
    std::process::ExitCode::from(entry(&args, &env))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    use std::sync::atomic::{AtomicUsize, Ordering};

    const DELTA_HELLO: &str = r#"{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"hello"}}}"#;
    const TEXT_BLOCK_START: &str = r#"{"type":"stream_event","event":{"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}}"#;

    fn gg(spec: &str, args: &[&str], claude_bin: Option<&str>) -> (u8, String, String) {
        gg_in(spec, args, claude_bin, &temp_dir(), "")
    }

    /// As `gg`, in the project directory `root` with the user pressing `keys`.
    fn gg_in(
        spec: &str,
        args: &[&str],
        claude_bin: Option<&str>,
        root: &Path,
        keys: &str,
    ) -> (u8, String, String) {
        let args: Vec<String> = args.iter().map(|a| a.to_string()).collect();
        let (mut out, mut err) = (Vec::new(), Vec::new());
        let mut input = keys.as_bytes();
        let env = Env { claude_bin, project_dir: root.to_str() };
        let code = run(spec, &args, &env, root, &mut input, &mut out, &mut err);
        (
            code,
            String::from_utf8(out).unwrap(),
            String::from_utf8(err).unwrap(),
        )
    }

    /// Creates a new empty directory for one test.
    fn temp_dir() -> std::path::PathBuf {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let dir = std::env::temp_dir().join(format!(
            "gg-unit-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// Writes an executable shell script standing in for claude and returns its path.
    fn fake_claude(body: &str) -> String {
        let path = temp_dir().join("claude");
        std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path.to_str().unwrap().to_string()
    }

    #[test]
    fn confirm_reads_a_y_or_n_keypress() {
        assert!(confirm(&mut "y".as_bytes()));
        assert!(confirm(&mut "Y".as_bytes()));
        assert!(!confirm(&mut "n".as_bytes()));
        assert!(!confirm(&mut "N".as_bytes()));
        assert!(confirm(&mut "x\n y".as_bytes()));
        assert!(!confirm(&mut "".as_bytes()));
    }

    #[test]
    fn confirm_reads_one_answer_at_a_time() {
        let mut keys = "y\nn\n".as_bytes();
        assert!(confirm(&mut keys));
        assert!(!confirm(&mut keys));
    }

    /// Lint output suggesting two fixes to a.md, and a project directory holding it.
    const SUGGESTED: &str = r#"[
        {"specFile": "a.md", "specNumber": "1", "suggestedFix": "- 1 ONE"},
        {"specFile": "a.md", "specNumber": "3", "suggestedFix": ""}
    ]"#;
    const SHOWN_ONE: &str = "\n  # a.md 1 will be replaced\n  ~ - 1 one\n    -> - 1 ONE\n\nAccept? (y/n) ";
    const SHOWN_THREE: &str = "\n  # a.md 3 will be deleted\n  - - 3 three\n\nAccept? (y/n) ";

    /// What lint shows of the two fixes in `SUGGESTED`, ending with its summary.
    fn shown(changed: usize, rejected: usize, ignored: usize) -> String {
        let summary = lint::summary(changed, rejected, ignored);
        format!("\n{}{SHOWN_ONE}{SHOWN_THREE}\n{summary}", lint::INTRO)
    }

    /// What lint shows when no fix is suggested.
    fn passed(ignored: usize) -> String {
        format!("\n{}\n{}", lint::PASS, lint::summary(0, 0, ignored))
    }

    fn project() -> std::path::PathBuf {
        let root = temp_dir();
        std::fs::write(root.join("a.md"), "- 1 one\n- 2 two\n- 3 three\n").unwrap();
        root
    }

    fn spec(root: &Path) -> String {
        std::fs::read_to_string(root.join("a.md")).unwrap()
    }

    fn result_event(text: &str) -> String {
        serde_json::json!({"type": "result", "is_error": false, "result": text}).to_string()
    }

    /// A fake claude whose final message is `output`, counting its runs.
    fn linting_claude(output: &str) -> String {
        let claude = fake_claude("echo run >> \"$0.runs\"\ncat \"$0.events\"");
        std::fs::write(format!("{claude}.events"), format!("{}\n", result_event(output))).unwrap();
        claude
    }

    fn lint_with(output: &str, root: &Path, keys: &str) -> (u8, String, String) {
        gg_in(SPEC, &["gg", "lint"], Some(&linting_claude(output)), root, keys)
    }

    #[test]
    fn lint_shows_each_fix_and_applies_the_accepted_ones() {
        let root = project();
        let (code, out, err) = lint_with(SUGGESTED, &root, "yn");
        assert_eq!(code, EXIT_OK);
        assert_eq!(out, shown(1, 1, 0));
        assert_eq!(err, "");
        assert_eq!(spec(&root), "- 1 ONE\n- 2 two\n- 3 three\n");

        let (code, _, _) = lint_with(SUGGESTED, &root, "ny");
        assert_eq!(code, EXIT_OK);
        assert_eq!(spec(&root), "- 1 ONE\n- 2 two\n");
    }

    #[test]
    fn lint_applies_accepted_fixes_without_claude() {
        let (claude, root) = (linting_claude(SUGGESTED), project());
        let (code, _, _) = gg_in(SPEC, &["gg", "lint"], Some(&claude), &root, "yy");
        assert_eq!(code, EXIT_OK);
        assert_eq!(spec(&root), "- 1 ONE\n- 2 two\n");
        assert_eq!(std::fs::read_to_string(format!("{claude}.runs")).unwrap(), "run\n");
    }

    #[test]
    fn lint_rejects_fixes_left_when_input_ends() {
        let root = project();
        let (code, out, _) = lint_with(SUGGESTED, &root, "y");
        assert_eq!(code, EXIT_OK);
        assert_eq!(out, shown(1, 1, 0));
        assert_eq!(spec(&root), "- 1 ONE\n- 2 two\n- 3 three\n");
    }

    #[test]
    fn lint_without_fixes_says_the_specs_pass() {
        let (code, out, err) = lint_with("[]", &project(), "");
        assert_eq!((code, out, err.as_str()), (EXIT_OK, passed(0), ""));
    }

    #[test]
    fn lint_reads_claudes_final_message_only() {
        let claude = fake_claude("cat \"$0.events\"");
        let events = format!("{DELTA_HELLO}\n{}\n", result_event("[]"));
        std::fs::write(format!("{claude}.events"), events).unwrap();
        let (code, out, err) = gg_in(SPEC, &["gg", "lint"], Some(&claude), &temp_dir(), "");
        assert_eq!((code, out, err.as_str()), (EXIT_OK, passed(0), ""));
    }

    /// A project directory whose specs hold three items.
    fn specs_project() -> std::path::PathBuf {
        let root = temp_dir();
        std::fs::create_dir_all(root.join("specs")).unwrap();
        std::fs::write(root.join("specs/a.md"), "- 1 one\n- 2 two\n- 3 three\n").unwrap();
        root
    }

    /// The numbers of the items in the lockfile under `root`.
    fn locked(root: &Path) -> Vec<String> {
        let lock = std::fs::read_to_string(root.join(lock::FILE)).unwrap();
        let lock: Value = serde_json::from_str(&lock).unwrap();
        let specs = lock["specs"].as_array().unwrap().iter();
        specs.map(|spec| spec["specNumber"].as_str().unwrap().to_string()).collect()
    }

    /// A project directory whose specs hold three items, all in the lockfile.
    fn locked_project() -> std::path::PathBuf {
        let root = specs_project();
        for number in ["1", "2", "3"] {
            lock::add(&root, "specs/a.md", number).unwrap();
        }
        root
    }

    /// Lint output suggesting `suggested` for item 1 of specs/a.md.
    fn suggesting(suggested: &str) -> String {
        serde_json::json!([{"specFile": "specs/a.md", "specNumber": "1", "suggestedFix": suggested}]).to_string()
    }

    #[test]
    fn lint_adds_every_drifted_item_when_it_suggests_no_fix() {
        let root = specs_project();
        lock::add(&root, "specs/a.md", "2").unwrap();
        std::fs::write(root.join("specs/a.md"), "- 1 one\n- 2 TWO\n- 3 three\n").unwrap();
        let (code, _, err) = lint_with("[]", &root, "");
        assert_eq!((code, err.as_str()), (EXIT_OK, ""));
        assert_eq!(locked(&root), ["1", "2", "3"]);
        assert_eq!(lock::drifted(&root), 0);
    }

    #[test]
    fn lint_adds_an_accepted_item_and_removes_a_rejected_one() {
        let root = locked_project();
        let before = lock::entries(&root);
        let suggested = SUGGESTED.replace("\"a.md\"", "\"specs/a.md\"");
        let (code, out, err) = lint_with(&suggested, &root, "yn");
        assert_eq!((code, err.as_str()), (EXIT_OK, ""));
        assert_eq!(out, shown(1, 1, 3).replace("a.md", "specs/a.md"));
        assert_eq!(locked(&root), ["1", "2"]);
        let after = lock::entries(&root);
        assert_ne!(after[0], before[0]);
        assert_eq!(after[1], before[1]);
        assert_eq!(lock::locked(&root), 2);
    }

    #[test]
    fn lint_removes_a_deleted_item_from_the_lockfile() {
        let root = locked_project();
        let suggested = SUGGESTED.replace("\"a.md\"", "\"specs/a.md\"");
        let (code, _, err) = lint_with(&suggested, &root, "ny");
        assert_eq!((code, err.as_str()), (EXIT_OK, ""));
        assert_eq!(locked(&root), ["2"]);
    }

    #[test]
    fn lint_leaves_an_item_the_lockfile_does_not_hold_out_of_it_when_rejected() {
        let root = specs_project();
        let (code, _, err) = lint_with(&suggesting("- 1 ONE"), &root, "n");
        assert_eq!((code, err.as_str()), (EXIT_OK, ""));
        assert_eq!(locked(&root), ["2", "3"]);
        let (code, _, err) = lint_with(&suggesting("- 1 ONE"), &root, "y");
        assert_eq!((code, err.as_str()), (EXIT_OK, ""));
        assert_eq!(locked(&root), ["1", "2", "3"]);
    }

    #[test]
    fn lint_locks_a_renumbered_item_under_its_new_number() {
        let root = locked_project();
        let (code, _, err) = lint_with(&suggesting("- 4 one"), &root, "y");
        assert_eq!((code, err.as_str()), (EXIT_OK, ""));
        assert_eq!(locked(&root), ["2", "3", "4"]);
        let (code, _, err) = lint_with(&suggesting("- 4 one"), &root, "y");
        assert_eq!((code, err.as_str()), (EXIT_FAILURE, "gg: fix does not apply to specs/a.md 1\n"));
        assert_eq!(locked(&root), ["2", "3", "4"]);
    }

    #[test]
    fn lint_removes_an_item_whose_accepted_fix_is_not_an_item() {
        let root = locked_project();
        let (code, _, err) = lint_with(&suggesting("one"), &root, "y");
        assert_eq!((code, err.as_str()), (EXIT_OK, ""));
        assert_eq!(locked(&root), ["2", "3"]);
    }

    #[test]
    fn state_add_and_rm_change_the_lockfile() {
        let root = specs_project();
        let state = |args: &[&str]| gg_in(SPEC, &[&["gg", "state"], args].concat(), None, &root, "");
        assert_eq!(state(&["add", "specs/a.md", "2"]), (EXIT_OK, String::new(), String::new()));
        assert_eq!(locked(&root), ["2"]);
        let (code, out, err) = state(&["add", "specs/a.md", "4"]);
        assert_eq!((code, out.as_str(), err.as_str()), (EXIT_FAILURE, "", "gg: specs/a.md 4 is not in the specs\n"));
        assert_eq!(state(&["rm", "specs/a.md", "2"]), (EXIT_OK, String::new(), String::new()));
        assert_eq!(locked(&root), Vec::<String>::new());
        let (code, out, err) = state(&["rm", "specs/a.md", "2"]);
        assert_eq!((code, out.as_str(), err.as_str()), (EXIT_FAILURE, "", "gg: specs/a.md 2 is not in specs.lock\n"));
    }

    #[test]
    fn init_creates_the_default_folder_layout() {
        let root = temp_dir();
        assert_eq!(gg_in(SPEC, &["gg", "init"], None, &root, ""), (EXIT_OK, String::new(), String::new()));
        assert_eq!(std::fs::read_to_string(root.join(project::SPECS_FILE)).unwrap(), project::SPECS);
        let (code, out, err) = gg_in(SPEC, &["gg", "init"], None, &root, "");
        assert_eq!((code, out.as_str(), err.as_str()), (EXIT_FAILURE, "", "gg: specs/specs.md already exists\n"));
    }

    #[test]
    fn scaffold_creates_the_document_of_the_feature() {
        let root = temp_dir();
        assert_eq!(gg_in(SPEC, &["gg", "scaffold", "hello"], None, &root, ""), (EXIT_OK, String::new(), String::new()));
        assert_eq!(std::fs::read_to_string(root.join("specs/hello.md")).unwrap(), project::scaffold_content("hello"));
        let args = ["gg", "scaffold", "feature", "other"];
        assert_eq!(gg_in(SPEC, &args, None, &root, ""), (EXIT_OK, String::new(), String::new()));
        assert!(root.join(project::scaffold_file("other")).exists());
        let (code, out, err) = gg_in(SPEC, &["gg", "scaffold", "a.b"], None, &root, "");
        assert_eq!(code, EXIT_FAILURE);
        assert_eq!(out, "");
        assert!(err.starts_with("gg: \"a.b\" is not a name to scaffold"), "stderr: {err}");
        let (code, out, err) = gg(SPEC, &["gg", "scaffold"], None);
        assert_eq!((code, out.as_str()), (EXIT_USAGE, ""));
        assert!(err.starts_with("gg: "), "stderr: {err}");
    }

    #[test]
    fn state_show_prints_the_table() {
        let root = specs_project();
        gg_in(SPEC, &["gg", "state", "add", "specs/a.md", "1"], None, &root, "");
        let drifted = "SPEC FILE   NUMBER  STATE\nspecs/a.md  2       added\nspecs/a.md  3       added\n";
        let summary = "\n0 modified, 2 added, 1 unchanged\n";
        let (code, out, err) = gg_in(SPEC, &["gg", "state", "show"], None, &root, "");
        assert_eq!((code, out, err.as_str()), (EXIT_OK, format!("{drifted}{summary}"), ""));
        let (code, out, err) = gg_in(SPEC, &["gg", "state", "show", "--all"], None, &root, "");
        let table = format!("{drifted}\nspecs/a.md  1       unchanged\n{summary}");
        assert_eq!((code, out, err.as_str()), (EXIT_OK, table, ""));
    }

    #[test]
    fn a_state_command_has_to_be_named_with_its_arguments() {
        let (code, out, err) = gg(SPEC, &["gg", "state"], None);
        assert_eq!((code, out.as_str()), (EXIT_USAGE, ""));
        assert!(err.contains("add") && err.contains("rm") && err.contains("show"), "stderr: {err}");
        let (code, out, _) = gg(SPEC, &["gg", "state", "add", "specs/a.md"], None);
        assert_eq!((code, out.as_str()), (EXIT_USAGE, ""));
    }

    #[test]
    fn lint_does_not_touch_the_lockfile_when_it_fails() {
        let root = specs_project();
        let (code, _, _) = lint_with("FAIL", &root, "");
        assert_eq!(code, EXIT_FAILURE);
        assert!(!root.join(lock::FILE).exists());
    }

    #[test]
    fn lint_fails_when_the_lockfile_cannot_be_written() {
        let root = specs_project();
        std::fs::create_dir_all(root.join(lock::FILE)).unwrap();
        let (code, _, err) = lint_with(&suggesting("- 1 ONE"), &root, "y");
        assert_eq!(code, EXIT_FAILURE);
        assert!(err.starts_with("gg: failed to write specs.lock: "), "stderr: {err}");
    }

    #[test]
    fn lint_fails_when_the_output_is_not_an_array_of_fixes() {
        let root = project();
        let (code, out, err) = lint_with("FAIL\n", &root, "yy");
        assert_eq!(code, EXIT_FAILURE);
        assert_eq!(out, "");
        assert!(err.starts_with("gg: invalid lint output: "), "stderr: {err}");
    }

    #[test]
    fn lint_fails_when_an_accepted_fix_does_not_apply() {
        let root = project();
        std::fs::write(root.join("a.md"), "changed\n").unwrap();
        let (code, _, err) = lint_with(SUGGESTED, &root, "nn");
        assert_eq!(code, EXIT_OK, "rejected fixes need not apply");
        assert_eq!(err, "");
        let (code, _, err) = lint_with(SUGGESTED, &root, "yn");
        assert_eq!(code, EXIT_FAILURE);
        assert_eq!(err, "gg: fix does not apply to a.md 1\n");
        assert_eq!(spec(&root), "changed\n");
    }

    #[test]
    fn lint_fails_when_the_file_is_missing_or_outside_the_project() {
        let (code, _, err) = lint_with(SUGGESTED, &temp_dir(), "yy");
        assert_eq!(code, EXIT_FAILURE);
        assert_eq!(err.matches("gg: fix does not apply to a.md ").count(), 2);

        let root = project();
        std::fs::create_dir_all(root.join("sub")).unwrap();
        let outside = SUGGESTED.replace("\"a.md\"", "\"../a.md\"");
        let (code, _, err) = lint_with(&outside, &root.join("sub"), "yy");
        assert_eq!(code, EXIT_FAILURE);
        assert!(err.contains("gg: fix does not apply to ../a.md 1\n"), "stderr: {err}");
        assert_eq!(spec(&root), "- 1 one\n- 2 two\n- 3 three\n");
    }

    #[test]
    fn lint_does_not_review_when_claude_fails() {
        let claude = fake_claude(&format!("echo '{}'; exit 3", result_event(SUGGESTED).replace('\n', " ")));
        let root = project();
        let (code, out, err) = gg_in(SPEC, &["gg", "lint"], Some(&claude), &root, "yy");
        assert_eq!(code, 3);
        assert_eq!(out, "");
        assert!(err.contains("a.md") && !err.contains(lint::PROMPT), "stderr: {err}");
        assert_eq!(spec(&root), "- 1 one\n- 2 two\n- 3 three\n");
    }

    #[test]
    fn lint_shows_no_progress_while_claude_runs() {
        let events = [tool_start("Read"), tool_start("Bash"), THINKING_START.to_string(), result_event("[]")];
        let claude = fake_claude(&format!("echo careful >&2\ncat <<'EOF'\n{}\nEOF", events.join("\n")));
        let (code, out, err) = gg_in(SPEC, &["gg", "lint"], Some(&claude), &project(), "");
        assert_eq!((code, out, err.as_str()), (EXIT_OK, passed(0), ""));
    }

    #[test]
    fn lint_shows_what_claude_wrote_to_stderr_when_it_fails() {
        let claude = fake_claude("echo careful >&2; exit 3");
        let (code, out, err) = gg_in(SPEC, &["gg", "lint"], Some(&claude), &project(), "");
        assert_eq!((code, out.as_str(), err.as_str()), (3, "", "careful\n"));
    }

    #[test]
    fn generate_refuses_while_specs_are_added_or_modified() {
        let (claude, root) = (linting_claude("[]"), specs_project());
        lock::add(&root, "specs/a.md", "1").unwrap();
        let (code, out, err) = gg_in(SPEC, &["gg", "generate"], Some(&claude), &root, "");
        let why = "gg: refusing to generate: 2 added or modified specs have not passed lint (see `gg state show`). Run `gg lint` first.\n";
        assert_eq!((code, out.as_str(), err.as_str()), (EXIT_FAILURE, "", why));
        assert!(!Path::new(&format!("{claude}.runs")).exists());

        let root = locked_project();
        let (code, out, err) = gg_in(SPEC, &["gg", "generate"], Some(&claude), &root, "");
        assert_eq!((code, out.as_str(), err.as_str()), (EXIT_OK, "⏺ []\n", ""));
    }

    #[test]
    fn generate_with_the_force_flag_generates_while_specs_are_added_or_modified() {
        let (claude, root) = (linting_claude("[]"), specs_project());
        let (code, out, err) = gg_in(SPEC, &["gg", "generate", "--force"], Some(&claude), &root, "");
        assert_eq!((code, out.as_str(), err.as_str()), (EXIT_OK, "⏺ []\n", ""));
    }

    #[test]
    fn lint_with_the_fix_flag_runs_the_fixing_workflow() {
        let (claude, root) = (linting_claude(SUGGESTED), project());
        let (code, out, err) = gg_in(SPEC, &["gg", "lint", "--fix"], Some(&claude), &root, "yn");
        assert_eq!((code, out, err.as_str()), (EXIT_OK, shown(1, 1, 0), ""));
        assert_eq!(spec(&root), "- 1 ONE\n- 2 two\n- 3 three\n");
    }

    #[test]
    fn skill_outputs_the_cli_as_a_skill() {
        let (code, out, err) = gg(SPEC, &["gg", "skill"], None);
        assert_eq!((code, err.as_str()), (EXIT_OK, ""));
        assert!(out.starts_with("---\nname: gg\ndescription: spec driven development tool. "), "stdout: {out}");
        assert!(out.contains("\n### `gg state add <spec-file> <spec-number>`\n"), "stdout: {out}");
        assert!(!out.contains("hook"), "stdout: {out}");
    }

    #[test]
    fn generate_does_not_review_fixes() {
        let (claude, root) = (linting_claude("[]"), project());
        let (code, out, err) = gg_in(SPEC, &["gg", "generate"], Some(&claude), &root, "yy");
        assert_eq!((code, out.as_str(), err.as_str()), (EXIT_OK, "⏺ []\n", ""));
    }

    /// Feeds lines through a `Stream` and returns what it printed and whether it failed.
    fn stream(lines: &[&str]) -> (String, bool) {
        let (out, _, failed) = stream_all(lines);
        (out, failed)
    }

    /// As `stream`, also returning the progress written to stderr.
    fn stream_all(lines: &[&str]) -> (String, String, bool) {
        stream_as(Show::Text, lines)
    }

    /// As `stream_all`, showing claude's output as `show` says.
    fn stream_as(show: Show, lines: &[&str]) -> (String, String, bool) {
        let (mut out, mut err) = (Vec::new(), Vec::new());
        let mut stream = Stream::new(show, true, &mut out, &mut err);
        for line in lines {
            stream.line(line);
        }
        stream.end();
        let failed = stream.failed;
        (
            String::from_utf8(out).unwrap(),
            String::from_utf8(err).unwrap(),
            failed,
        )
    }

    fn tool_start(name: &str) -> String {
        format!(
            r#"{{"type":"stream_event","event":{{"type":"content_block_start","index":0,"content_block":{{"type":"tool_use","name":"{name}"}}}}}}"#
        )
    }

    /// The progress written to stderr when claude calls the tools `names` in turn.
    fn log_of(names: &[&str]) -> String {
        let lines: Vec<String> = names.iter().map(|name| tool_start(name)).collect();
        let lines: Vec<&str> = lines.iter().map(String::as_str).collect();
        stream_all(&lines).1
    }

    const THINKING_START: &str = r#"{"type":"stream_event","event":{"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}}"#;
    const THINKING_TEXT: &str = r#"{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"hmm"}}}"#;
    const BLOCK_STOP: &str = r#"{"type":"stream_event","event":{"type":"content_block_stop","index":0}}"#;

    #[test]
    fn stream_logs_tool_calls_on_stderr() {
        let (out, err, _) = stream_all(&[&tool_start("Read"), BLOCK_STOP]);
        assert_eq!(out, "");
        assert_eq!(err, "reading 1 file ...\n");
    }

    #[test]
    fn stream_names_what_each_tool_does() {
        assert_eq!(log_of(&["Grep"]), "searching for 1 pattern ...\n");
        assert_eq!(log_of(&["Glob"]), "searching for 1 pattern ...\n");
        assert_eq!(log_of(&["Edit"]), "writing 1 file ...\n");
        assert_eq!(log_of(&["Write"]), "writing 1 file ...\n");
        assert_eq!(log_of(&["NotebookEdit"]), "writing 1 file ...\n");
        assert_eq!(log_of(&["Skill"]), "calling 1 tool ...\n");
        let (_, err, _) = stream_all(&[
            r#"{"type":"stream_event","event":{"type":"content_block_start","content_block":{"type":"tool_use"}}}"#,
        ]);
        assert_eq!(err, "calling 1 tool ...\n");
    }

    #[test]
    fn stream_counts_a_run_of_one_activity_on_one_running_log_line() {
        assert_eq!(
            log_of(&["Grep", "Read", "Read", "Grep"]),
            "searching for 1 pattern ...\n\
             reading 1 file ...\
             \rreading 2 files ...\n\
             searching for 1 pattern ...\n"
        );
    }

    #[test]
    fn stream_logs_thinking_once_per_line() {
        let (out, err, _) = stream_all(&[
            THINKING_START,
            THINKING_TEXT,
            BLOCK_STOP,
            THINKING_START,
            &tool_start("Read"),
            THINKING_START,
        ]);
        assert_eq!(out, "");
        assert_eq!(err, "thinking ...\nreading 1 file ...\nthinking ...\n");
    }

    #[test]
    fn stream_starts_a_new_log_line_after_output() {
        let (out, err, _) = stream_all(&[&tool_start("Read"), DELTA_HELLO, &tool_start("Read")]);
        assert_eq!(out, "hello\n");
        assert_eq!(err, "reading 1 file ...\nreading 1 file ...\n");
        let (_, err, _) = stream_all(&[THINKING_START, DELTA_HELLO]);
        assert_eq!(err, "thinking ...\n");
    }

    /// An event carrying a piece of the json of a tool call's input.
    fn input_delta(json: &str) -> String {
        serde_json::json!({
            "type": "stream_event",
            "event": {
                "type": "content_block_delta",
                "index": 0,
                "delta": {"type": "input_json_delta", "partial_json": json}
            }
        })
        .to_string()
    }

    #[test]
    fn one_line_shows_a_command_in_full() {
        assert_eq!(one_line("git diff --stat HEAD"), "git diff --stat HEAD");
        assert_eq!(one_line("nix develop\n-c  cargo test"), "nix develop -c cargo test");
        assert_eq!(one_line(" ls "), "ls");
        assert_eq!(one_line(""), "...");
        let long = "echo ".repeat(100);
        assert_eq!(one_line(&long), long.trim_end());
    }

    #[test]
    fn stream_logs_each_command_on_its_own_line() {
        let (out, err, _) = stream_all(&[
            &tool_start("Bash"),
            &input_delta(r#"{"command":"git di"#),
            &input_delta(r#"ff --stat","description":"x"}"#),
            BLOCK_STOP,
            &tool_start("Read"),
            BLOCK_STOP,
            &tool_start("Bash"),
            &input_delta(r#"{"command":"ls"}"#),
            BLOCK_STOP,
            &tool_start("Bash"),
            &input_delta(r#"{"command":"ls"}"#),
            BLOCK_STOP,
        ]);
        assert_eq!(out, "");
        assert_eq!(
            err,
            "bash(git diff --stat) ...\nreading 1 file ...\nbash(ls) ...\nbash(ls) ...\n"
        );
    }

    #[test]
    fn stream_logs_a_command_whose_call_does_not_end() {
        let ls = input_delta(r#"{"command":"ls"}"#);
        let (_, err, _) = stream_all(&[&tool_start("Bash"), &ls, &tool_start("Bash"), &ls]);
        assert_eq!(err, "bash(ls) ...\nbash(ls) ...\n");
        let (_, err, _) = stream_all(&[&tool_start("Bash"), &ls, &tool_start("Read")]);
        assert_eq!(err, "bash(ls) ...\nreading 1 file ...\n");
        let (out, err, _) = stream_all(&[&tool_start("Bash"), &ls, DELTA_HELLO]);
        assert_eq!((out.as_str(), err.as_str()), ("hello\n", "bash(ls) ...\n"));
    }

    #[test]
    fn stream_logs_a_command_it_cannot_read() {
        assert_eq!(log_of(&["Bash"]), "bash(...) ...\n");
        let (_, err, _) = stream_all(&[&tool_start("Bash"), &input_delta(r#"{"comm"#), BLOCK_STOP]);
        assert_eq!(err, "bash(...) ...\n");
        let (_, err, _) = stream_all(&[&tool_start("Bash"), &input_delta("{}"), BLOCK_STOP]);
        assert_eq!(err, "bash(...) ...\n");
    }

    #[test]
    fn generate_runs_the_generate_skill_non_interactively() {
        let claude = fake_claude(r#"echo "$@""#);
        let (code, out, err) = gg(SPEC, &["gg", "generate"], Some(&claude));
        assert_eq!(code, EXIT_OK);
        assert_eq!(
            out,
            "-p /generate --output-format stream-json --verbose --include-partial-messages\n"
        );
        assert_eq!(err, "");
    }

    #[test]
    fn lint_runs_the_lint_skill_non_interactively() {
        let claude = fake_claude(r#"echo "$@" > "$0.args"; echo '[]'"#);
        let (code, out, _) = gg_in(SPEC, &["gg", "lint"], Some(&claude), &temp_dir(), "");
        assert_eq!(code, EXIT_OK);
        assert_eq!(out, passed(0));
        assert_eq!(
            std::fs::read_to_string(format!("{claude}.args")).unwrap(),
            "-p /lint --output-format stream-json --verbose --include-partial-messages\n"
        );
    }

    #[test]
    fn claude_text_is_printed_from_stream_events() {
        let claude = fake_claude(&format!("echo '{DELTA_HELLO}'"));
        let (code, out, err) = gg(SPEC, &["gg", "generate"], Some(&claude));
        assert_eq!(code, EXIT_OK);
        assert_eq!(out, "⏺ hello\n");
        assert_eq!(err, "");
    }

    #[test]
    fn claude_gets_no_stdin() {
        let claude = fake_claude(&format!("[ -z \"$(cat)\" ] && echo '{DELTA_HELLO}'"));
        let (_, out, _) = gg(SPEC, &["gg", "generate"], Some(&claude));
        assert_eq!(out, "⏺ hello\n");
    }

    #[test]
    fn claude_exit_code_is_returned() {
        let claude = fake_claude("exit 3");
        let (code, out, err) = gg(SPEC, &["gg", "generate"], Some(&claude));
        assert_eq!(code, 3);
        assert_eq!(out, "");
        assert_eq!(err, "");
    }

    #[test]
    fn claude_error_result_is_a_failure() {
        let claude = fake_claude(r#"echo '{"type":"result","is_error":true,"result":"boom"}'"#);
        let (code, out, _) = gg(SPEC, &["gg", "generate"], Some(&claude));
        assert_eq!(code, EXIT_FAILURE);
        assert_eq!(out, "⏺ boom\n");
        let (code, out, err) = gg(SPEC, &["gg", "lint"], Some(&claude));
        assert_eq!(code, EXIT_FAILURE);
        assert_eq!(out, "");
        assert_eq!(err, "boom\n");
    }

    #[test]
    fn claude_killed_by_a_signal_is_a_failure() {
        let claude = fake_claude("kill -9 $$");
        let (code, _, _) = gg(SPEC, &["gg", "generate"], Some(&claude));
        assert_eq!(code, EXIT_FAILURE);
    }

    #[test]
    fn missing_claude_is_a_failure() {
        let (code, out, err) = gg(SPEC, &["gg", "generate"], Some("/nonexistent/claude"));
        assert_eq!(code, EXIT_FAILURE);
        assert_eq!(out, "");
        assert!(
            err.starts_with("gg: failed to run /nonexistent/claude: "),
            "stderr: {err}"
        );
    }

    #[test]
    fn stream_prints_text_deltas_in_order() {
        let (out, failed) = stream(&[DELTA_HELLO, DELTA_HELLO]);
        assert_eq!(out, "hellohello\n");
        assert!(!failed);
    }

    #[test]
    fn stream_separates_text_blocks_with_a_blank_line() {
        let (out, _) = stream(&[TEXT_BLOCK_START, DELTA_HELLO, TEXT_BLOCK_START, DELTA_HELLO]);
        assert_eq!(out, "hello\n\nhello\n");
    }

    /// An event in which claude says `text`.
    fn delta(text: &str) -> String {
        let delta = serde_json::json!({"type": "text_delta", "text": text});
        serde_json::json!({"type": "stream_event", "event": {"type": "content_block_delta", "delta": delta}}).to_string()
    }

    #[test]
    fn stream_shows_each_thing_claude_says_as_a_point() {
        let lines = [TEXT_BLOCK_START, &delta("one\n"), &delta("more\n\n"), BLOCK_STOP, TEXT_BLOCK_START, &delta("two")];
        let (out, err, _) = stream_as(Show::Points, &lines);
        assert_eq!((out.as_str(), err.as_str()), ("⏺ one\nmore\n⏺ two\n", ""));
        let (out, err, _) = stream_as(Show::Points, &[&delta("one"), &tool_start("Read"), &delta("two"), "plain"]);
        assert_eq!((out.as_str(), err.as_str()), ("⏺ one\n⏺ two\nplain\n", "reading 1 file ...\n"));
        let (out, _, _) = stream_as(Show::Points, &[TEXT_BLOCK_START, &delta(" \n"), BLOCK_STOP]);
        assert_eq!(out, "");
    }

    #[test]
    fn stream_shows_the_summary_after_the_points() {
        let summary = "Generate: success. 1 specs generated.";
        let (out, _, _) = stream_as(Show::Points, &[&delta("one"), BLOCK_STOP, &delta(summary)]);
        assert_eq!(out, format!("⏺ one\n\n{summary}\n"));
        let (out, _, _) = stream_as(Show::Points, &[&delta(&format!("one\n\n{summary}\n")), &result_event("one")]);
        assert_eq!(out, format!("⏺ one\n\n{summary}\n"));
        let (out, _, _) = stream_as(Show::Points, &[&delta(&format!("{summary}\nnot the last line"))]);
        assert_eq!(out, format!("⏺ {summary}\nnot the last line\n"));
        let (out, _, _) = stream_as(Show::Points, &[&result_event(summary)]);
        assert_eq!(out, format!("\n{summary}\n"));
    }

    #[test]
    fn generate_with_the_verbose_flag_logs_what_claude_does() {
        let events = [tool_start("Read"), THINKING_START.to_string(), delta("done")];
        let claude = fake_claude(&format!("cat <<'EOF'\n{}\nEOF", events.join("\n")));
        let (code, out, err) = gg(SPEC, &["gg", "generate", "--verbose"], Some(&claude));
        assert_eq!((code, out.as_str(), err.as_str()), (EXIT_OK, "⏺ done\n", "reading 1 file ...\nthinking ...\n"));
        let (code, out, err) = gg(SPEC, &["gg", "generate"], Some(&claude));
        assert_eq!((code, out.as_str(), err.as_str()), (EXIT_OK, "⏺ done\n", ""));
    }

    #[test]
    fn lint_with_the_verbose_flag_logs_all_output() {
        let events = [tool_start("Read"), delta("[]")];
        let claude = fake_claude(&format!("cat <<'EOF'\n{}\nEOF", events.join("\n")));
        let (code, out, err) = gg_in(SPEC, &["gg", "lint", "--verbose"], Some(&claude), &project(), "");
        assert_eq!((code, out, err.as_str()), (EXIT_OK, format!("[]\n{}", passed(0)), "reading 1 file ...\n"));
    }

    #[test]
    fn stream_ignores_other_events() {
        let (out, err, failed) = stream_all(&[
            r#"{"type":"system","subtype":"init"}"#,
            r#"{"type":"stream_event","event":{"type":"message_start"}}"#,
            r#"{"type":"stream_event","event":{"type":"content_block_start","content_block":{"type":"other"}}}"#,
            r#"{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"input_json_delta","partial_json":"{}"}}}"#,
            r#"{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta"}}}"#,
            r#"{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":""}}}"#,
            r#"{"no_type":true}"#,
            "",
        ]);
        assert_eq!(err, "");
        assert_eq!(out, "");
        assert!(!failed);
    }

    #[test]
    fn stream_passes_through_lines_that_are_not_events() {
        let (out, _) = stream(&[DELTA_HELLO, "plain text", "42"]);
        assert_eq!(out, "hello\nplain text\n42\n");
    }

    #[test]
    fn stream_does_not_repeat_the_result_after_streaming_it() {
        let (out, failed) = stream(&[
            DELTA_HELLO,
            r#"{"type":"result","is_error":false,"result":"hello"}"#,
        ]);
        assert_eq!(out, "hello\n");
        assert!(!failed);
    }

    #[test]
    fn stream_prints_the_result_when_nothing_was_streamed() {
        let (out, failed) = stream(&[r#"{"type":"result","is_error":false,"result":"done"}"#]);
        assert_eq!(out, "done\n");
        assert!(!failed);
    }

    #[test]
    fn stream_records_an_error_result_without_text() {
        let (out, failed) = stream(&[r#"{"type":"result","is_error":true}"#]);
        assert_eq!(out, "");
        assert!(failed);
    }

    #[test]
    fn entry_runs_gg_on_the_process_streams() {
        let args = |args: &[&str]| args.iter().map(|a| a.to_string()).collect::<Vec<_>>();
        assert_eq!(entry(&args(&["gg", "nope"]), &Env::default()), EXIT_USAGE);
        let claude = fake_claude("exit 3");
        let env = Env { claude_bin: Some(&claude), ..Env::default() };
        assert_eq!(entry(&args(&["gg", "lint"]), &env), 3);
    }

    #[test]
    fn no_command_prints_help_to_stderr() {
        let (code, out, err) = gg(SPEC, &["gg"], None);
        assert_eq!(code, EXIT_USAGE);
        assert_eq!(out, "");
        assert!(err.contains("generate"), "stderr: {err}");
        assert!(!err.contains("hook"), "stderr: {err}");
    }

    #[test]
    fn the_prevent_writes_hook_blocks_a_write_to_the_specs() {
        let root = temp_dir();
        let write = |path: &str| serde_json::json!({"tool_input": {"file_path": path}}).to_string();
        let args = ["gg", "hook", "prevent-writes"];
        let (code, out, err) = gg_in(SPEC, &args, None, &root, &write("specs/a.md"));
        assert_eq!(code, EXIT_BLOCK);
        assert_eq!(out, "");
        assert_eq!(err, "specs/ is protected: claude may not write to it\n");
        let (code, out, err) = gg_in(SPEC, &args, None, &root, &write("Cargo.toml"));
        assert_eq!((code, out.as_str(), err.as_str()), (EXIT_OK, "", ""));
    }

    #[test]
    fn the_lint_output_hook_blocks_output_that_is_not_an_array_of_fixes() {
        let stop = |message: &str| serde_json::json!({"last_assistant_message": message}).to_string();
        let args = ["gg", "hook", "lint-output"];
        let (code, out, err) = gg_in(SPEC, &args, None, &temp_dir(), &stop("PASS"));
        assert_eq!(code, EXIT_BLOCK);
        assert_eq!(out, "");
        assert!(err.contains("- output is not json"), "stderr: {err}");
        let (code, out, err) = gg_in(SPEC, &args, None, &temp_dir(), &stop("[]"));
        assert_eq!((code, out.as_str(), err.as_str()), (EXIT_OK, "", ""));
    }

    #[test]
    fn a_hook_has_to_be_named() {
        let (code, out, err) = gg(SPEC, &["gg", "hook"], None);
        assert_eq!(code, EXIT_USAGE);
        assert_eq!(out, "");
        assert!(err.contains("prevent-writes") && err.contains("lint-output"), "stderr: {err}");
    }

    #[test]
    fn unknown_command_is_a_usage_error() {
        let (code, out, err) = gg(SPEC, &["gg", "nope"], None);
        assert_eq!(code, EXIT_USAGE);
        assert_eq!(out, "");
        assert!(err.starts_with("gg: "), "stderr: {err}");
    }

    #[test]
    fn invalid_spec_is_a_failure() {
        let (code, out, err) = gg("cmd {", &["gg", "generate"], None);
        assert_eq!(code, EXIT_FAILURE);
        assert_eq!(out, "");
        assert!(err.starts_with("gg: invalid cli spec: "), "stderr: {err}");
    }
}
