use std::io::{Read, Write};
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::time::{Duration, Instant};

use cucumber::gherkin::Step;
use cucumber::{World as _, given, then, when};

#[derive(Debug, Default, cucumber::World)]
struct World {
    /// The project directory gg is run in.
    dir: Option<PathBuf>,
    claude_bin: Option<PathBuf>,
    /// A gg process started but not yet finished, and the chunks of stdout it has produced.
    child: Option<Child>,
    chunks: Option<Receiver<(Source, Vec<u8>)>>,
    stdout: String,
    stderr: String,
    code: Option<i32>,
    /// The stdin of a gg process started but not yet finished.
    stdin: Option<ChildStdin>,
    /// The keys pressed while gg ran.
    keys: String,
    /// The transcript of the claude session a hook is run in.
    transcript: Option<PathBuf>,
    /// The lockfile as it was when the scenario remembered it.
    remembered: Option<serde_json::Value>,
}

impl World {
    /// The scenario's own project directory, created on first use.
    fn dir(&mut self) -> PathBuf {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        self.dir
            .get_or_insert_with(|| {
                let dir = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join(format!(
                    "bdd-{}-{}",
                    std::process::id(),
                    NEXT.fetch_add(1, Ordering::Relaxed)
                ));
                std::fs::create_dir_all(&dir).expect("failed to create tmp dir");
                dir
            })
            .clone()
    }

    /// Writes an executable shell script standing in for claude, outside the project files.
    fn fake_claude(&mut self, body: &str) {
        let bin = self.dir().join(".bin");
        std::fs::create_dir_all(&bin).expect("failed to create bin dir");
        let path = bin.join("claude");
        std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).expect("failed to write fake claude");
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755))
            .expect("failed to chmod fake claude");
        self.claude_bin = Some(path);
    }

    /// A file next to the fake claude, used to pass information to or from it.
    fn claude_file(&self, suffix: &str) -> PathBuf {
        let bin = self.claude_bin.as_ref().expect("no fake claude");
        PathBuf::from(format!("{}.{suffix}", bin.display()))
    }

    fn gg(&self, line: &str) -> Command {
        let mut words = line.split_whitespace();
        assert_eq!(words.next(), Some("gg"), "command must start with gg");
        let mut cmd = Command::new(env!("CARGO_BIN_EXE_gg"));
        cmd.args(words);
        if let Some(dir) = &self.dir {
            cmd.current_dir(dir);
        }
        if let Some(claude_bin) = &self.claude_bin {
            cmd.env("GG_CLAUDE_BIN", claude_bin);
        }
        cmd
    }
}

/// Which of gg's streams a chunk of output came from.
#[derive(Debug, Clone, Copy, PartialEq)]
enum Source {
    Stdout,
    Stderr,
}

/// Forwards everything read from one of gg's streams to the scenario, as it arrives.
fn forward(mut from: impl Read + Send + 'static, source: Source, tx: Sender<(Source, Vec<u8>)>) {
    std::thread::spawn(move || {
        let mut buf = [0u8; 4096];
        while let Ok(n) = from.read(&mut buf) {
            if n == 0 || tx.send((source, buf[..n].to_vec())).is_err() {
                break;
            }
        }
    });
}

/// One of claude's `stream-json` events, as a line.
fn stream_event(event: serde_json::Value) -> String {
    format!("{}\n", serde_json::json!({"type": "stream_event", "event": event}))
}

fn block_start(block: serde_json::Value) -> String {
    stream_event(serde_json::json!({"type": "content_block_start", "index": 0, "content_block": block}))
}

fn block_stop() -> String {
    stream_event(serde_json::json!({"type": "content_block_stop", "index": 0}))
}

/// The events of claude calling the tool `name`.
fn tool_events(name: &str) -> String {
    block_start(serde_json::json!({"type": "tool_use", "name": name})) + &block_stop()
}

/// The events of claude running `command` with its Bash tool.
fn bash_events(command: &str) -> String {
    let input = serde_json::json!({"command": command, "description": "runs it"}).to_string();
    let delta = serde_json::json!({"type": "input_json_delta", "partial_json": input});
    block_start(serde_json::json!({"type": "tool_use", "name": "Bash", "input": {}}))
        + &stream_event(serde_json::json!({"type": "content_block_delta", "index": 0, "delta": delta}))
        + &block_stop()
}

fn thinking_events() -> String {
    block_start(serde_json::json!({"type": "thinking", "thinking": ""})) + &block_stop()
}

fn text_event(text: &str) -> String {
    format!(
        r#"{{"type":"stream_event","event":{{"type":"content_block_delta","index":0,"delta":{{"type":"text_delta","text":"{text}"}}}}}}"#
    )
}

#[given("a fake claude that records its arguments")]
async fn fake_claude_records(w: &mut World) {
    w.fake_claude(r#"echo "$@" > "$0.args"; echo '[]'"#);
}

impl World {
    /// The fake does what the `events` say, thinks and says the first text, then waits
    /// (up to 10s) for a release file before saying the second.
    fn fake_claude_waits(&mut self, events: String, first: &str, second: &str) {
        self.fake_claude(
            "cat \"$0.events\"\ni=0\nwhile [ ! -e \"$0.release\" ] && [ $i -lt 100 ]; do sleep 0.1; i=$((i+1)); done\ncat \"$0.late\"",
        );
        let events = events + &thinking_events() + &say_event(first);
        std::fs::write(self.claude_file("events"), events).expect("failed to write events");
        std::fs::write(self.claude_file("late"), say_event(second)).expect("failed to write events");
    }
}

#[given(
    expr = "a fake claude that calls the tool {string}, thinks, says {string} then waits before saying {string}"
)]
async fn fake_claude_calls_and_waits(w: &mut World, tool: String, first: String, second: String) {
    w.fake_claude_waits(tool_events(&tool), &first, &second);
}

#[given(
    expr = "a fake claude that runs the command {string}, thinks, says {string} then waits before saying {string}"
)]
async fn fake_claude_runs_and_waits(w: &mut World, command: String, first: String, second: String) {
    w.fake_claude_waits(bash_events(&command), &first, &second);
}

/// The fake does what the table says, a row at a time: `thinks`, `runs` a command,
/// `calls` a tool or `says` a text.
#[given("a fake claude that in turn:")]
#[when("claude will in turn:")]
async fn fake_claude_in_turn(w: &mut World, step: &Step) {
    let table = step.table.as_ref().expect("step needs a table");
    let events: String = table
        .rows
        .iter()
        .map(|row| match (row[0].as_str(), row[1].as_str()) {
            ("runs", command) => bash_events(command),
            ("calls", tool) => tool_events(tool),
            ("thinks", _) => thinking_events(),
            ("says", text) => say_event(text),
            (action, _) => panic!("the fake claude cannot {action:?}"),
        })
        .collect();
    w.fake_claude("cat \"$0.events\"");
    std::fs::write(w.claude_file("events"), events).expect("failed to write events");
}

/// The lines of the log as a terminal shows them once gg is done: a line written again
/// from its start (after a carriage return) replaces what the line showed before.
fn shown_log(stderr: &str) -> Vec<&str> {
    stderr.split_inclusive('\n').map(|line| line.rsplit('\r').next().unwrap_or(line)).collect()
}

#[then("the running log on stderr is:")]
async fn running_log_is(w: &mut World, step: &Step) {
    let shown: String = shown_log(&w.stderr).concat();
    assert_eq!(shown, docstring(step), "stderr: {:?}", w.stderr);
}

fn docstring(step: &Step) -> String {
    let text = step.docstring.as_deref().expect("step needs a docstring");
    format!("{}\n", text.trim_matches('\n'))
}

/// The scenario's project directory is created new and empty, under the build's tmp dir.
#[given("a new temporary directory that I navigate into")]
async fn new_tmp_dir(w: &mut World) {
    let dir = w.dir();
    assert_eq!(std::fs::read_dir(dir).expect("no tmp dir").count(), 0, "the directory is not empty");
}

#[given(expr = "a file {string} containing:")]
#[when(expr = "the file {string} is changed to:")]
async fn file_containing(w: &mut World, path: String, step: &Step) {
    let path = w.dir().join(path);
    std::fs::create_dir_all(path.parent().expect("no parent")).expect("failed to create dir");
    std::fs::write(path, docstring(step)).expect("failed to write file");
}

/// One event in which claude says `text`.
fn say_event(text: &str) -> String {
    let event = serde_json::json!({
        "type": "stream_event",
        "event": {
            "type": "content_block_delta",
            "index": 0,
            "delta": {"type": "text_delta", "text": text}
        }
    });
    format!("{event}\n")
}

/// The fake says the docstring as its output, in one text event, and counts its runs.
#[given("a fake claude whose lint output is:")]
#[when("claude's lint output will be:")]
async fn fake_claude_lint_output(w: &mut World, step: &Step) {
    w.fake_claude("echo run >> \"$0.runs\"\ncat \"$0.events\"");
    std::fs::write(w.claude_file("events"), say_event(&docstring(step))).expect("failed to write events");
}

/// As the fake whose lint output is the docstring, also writing `warning` to its stderr.
#[given(expr = "a fake claude that warns {string} on stderr, whose lint output is:")]
async fn fake_claude_warns(w: &mut World, warning: String, step: &Step) {
    w.fake_claude(&format!("echo '{warning}' >&2\ncat \"$0.events\""));
    std::fs::write(w.claude_file("events"), say_event(&docstring(step))).expect("failed to write events");
}

#[when(expr = "I run {string} and press {string}")]
async fn run_and_press(w: &mut World, line: String, keys: String) {
    let mut child = w
        .gg(&line)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("failed to start gg");
    child
        .stdin
        .take()
        .expect("no stdin")
        .write_all(keys.as_bytes())
        .expect("failed to press keys");
    w.keys = keys;
    let out = child.wait_with_output().expect("failed to wait for gg");
    w.stdout = String::from_utf8_lossy(&out.stdout).into_owned();
    w.stderr = String::from_utf8_lossy(&out.stderr).into_owned();
    w.code = out.status.code();
}

#[then(expr = "I was prompted with {string} {int} times")]
async fn prompted_times(w: &mut World, prompt: String, times: usize) {
    assert_eq!(w.stdout.matches(&prompt).count(), times, "stdout: {}", w.stdout);
}

#[then(expr = "stdout mentions {string}")]
async fn stdout_mentions(w: &mut World, expected: String) {
    assert!(w.stdout.contains(&expected), "stdout: {}", w.stdout);
}

#[then("stdout mentions:")]
async fn stdout_mentions_lines(w: &mut World, step: &Step) {
    assert!(w.stdout.contains(&docstring(step)), "stdout: {}", w.stdout);
}

#[then("stdout is empty")]
async fn stdout_is_empty(w: &mut World) {
    assert_eq!(w.stdout, "");
}

/// What a terminal shows of a run of gg: its stdout with, after each prompt, the key the
/// user pressed to answer it, which the terminal echoes and ends the line with.
#[then("the terminal, with the keys I pressed, shows:")]
async fn terminal_shows(w: &mut World, step: &Step) {
    const PROMPT: &str = "Accept? (y/n) ";
    let mut keys = w.keys.chars();
    let mut parts = w.stdout.split(PROMPT);
    let mut terminal = parts.next().unwrap_or_default().to_string();
    for part in parts {
        let key = keys.next().expect("more prompts than keys pressed");
        terminal.push_str(&format!("{PROMPT}{key}\n{part}"));
    }
    // The docstring loses the blank line gg's output starts with.
    assert_eq!(terminal, format!("\n{}", docstring(step)));
}

#[then("stdout is:")]
async fn stdout_is_lines(w: &mut World, step: &Step) {
    assert_eq!(w.stdout, docstring(step));
}

#[then(expr = "the file {string} contains:")]
async fn file_contains(w: &mut World, path: String, step: &Step) {
    let content = std::fs::read_to_string(w.dir().join(path)).expect("failed to read file");
    assert_eq!(content, docstring(step));
}

#[when(expr = "I run {string}")]
async fn run(w: &mut World, line: String) {
    let out = w.gg(&line).output().expect("failed to run gg");
    w.stdout = String::from_utf8_lossy(&out.stdout).into_owned();
    w.stderr = String::from_utf8_lossy(&out.stderr).into_owned();
    w.code = out.status.code();
}

#[when(expr = "I start {string}")]
async fn start(w: &mut World, line: String) {
    let mut child = w
        .gg(&line)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .expect("failed to start gg");
    w.stdin = child.stdin.take();
    let (tx, rx) = channel();
    forward(child.stdout.take().expect("no stdout"), Source::Stdout, tx.clone());
    forward(child.stderr.take().expect("no stderr"), Source::Stderr, tx);
    w.child = Some(child);
    w.chunks = Some(rx);
}

impl World {
    fn record(&mut self, source: Source, chunk: &[u8]) {
        let text = String::from_utf8_lossy(chunk);
        match source {
            Source::Stdout => self.stdout.push_str(&text),
            Source::Stderr => self.stderr.push_str(&text),
        }
    }

    fn output(&self, source: Source) -> &str {
        match source {
            Source::Stdout => &self.stdout,
            Source::Stderr => &self.stderr,
        }
    }

    /// Records what gg writes until `done` or, failing that, for `wait`.
    fn read_until(&mut self, wait: Duration, done: impl Fn(&Self) -> bool) -> bool {
        let deadline = Instant::now() + wait;
        while !done(self) {
            let left = deadline.saturating_duration_since(Instant::now());
            let chunks = self.chunks.as_ref().expect("gg was not started");
            match chunks.recv_timeout(left) {
                Ok((from, chunk)) => self.record(from, &chunk),
                Err(_) => return false,
            }
        }
        true
    }

    /// Waits (up to 5s) for `expected` to appear on a stream of the running gg.
    fn shows(&mut self, source: Source, expected: &str) {
        assert!(
            self.read_until(Duration::from_secs(5), |w| w.output(source).contains(expected)),
            "{expected:?} was not shown on {source:?}; stdout so far: {:?}, stderr so far: {:?}",
            self.stdout,
            self.stderr
        );
    }

    /// Waits (up to 5s) for `expected` to appear on a stream before claude is released.
    fn shows_while_waiting(&mut self, source: Source, expected: &str) {
        self.shows(source, expected);
        assert!(
            !self.claude_file("release").exists(),
            "claude had already been released"
        );
    }
}

#[then(expr = "stdout shows {string} while claude is still waiting")]
async fn stdout_shows_while_waiting(w: &mut World, expected: String) {
    w.shows_while_waiting(Source::Stdout, &expected);
}

#[then(expr = "stderr shows {string} while claude is still waiting")]
async fn stderr_shows_while_waiting(w: &mut World, expected: String) {
    w.shows_while_waiting(Source::Stderr, &expected);
}

/// Waits for gg to show `first` and, after it, `then`, since the last answer.
#[then(expr = "stdout shows {string} and then {string}")]
async fn stdout_shows_then(w: &mut World, first: String, then: String) {
    let from = w.stdout.len();
    let shown = |w: &World| w.stdout[from..].find(&first).is_some_and(|at| w.stdout[from + at..].contains(&then));
    assert!(w.read_until(Duration::from_secs(5), shown), "stdout so far: {:?}", w.stdout);
}

/// Gives gg half a second to show more than it should.
#[then(expr = "stdout does not yet show {string}")]
async fn stdout_does_not_yet_show(w: &mut World, unexpected: String) {
    w.read_until(Duration::from_millis(500), |_| false);
    assert!(!w.stdout.contains(&unexpected), "stdout so far: {:?}", w.stdout);
}

#[when(expr = "I press {string}")]
async fn press(w: &mut World, keys: String) {
    let stdin = w.stdin.as_mut().expect("gg was not started");
    stdin.write_all(keys.as_bytes()).expect("failed to press keys");
    stdin.flush().expect("failed to press keys");
}

impl World {
    /// Records the rest of what the started gg writes, and its exit code.
    fn finish(&mut self) {
        self.stdin = None;
        let chunks = self.chunks.take().expect("gg was not started");
        for (source, chunk) in chunks {
            self.record(source, &chunk);
        }
        let status = self.child.take().expect("gg was not started").wait().expect("failed to wait for gg");
        self.code = status.code();
    }
}

#[then(expr = "gg finishes with exit code {int}")]
async fn finishes_with(w: &mut World, code: i32) {
    let stdin = w.stdin.take();
    w.finish();
    drop(stdin);
    assert_eq!(w.code, Some(code), "stderr: {}", w.stderr);
}

#[when("claude is allowed to finish")]
async fn release_claude(w: &mut World) {
    std::fs::write(w.claude_file("release"), "").expect("failed to release claude");
    w.finish();
}

#[then(expr = "the exit code is {int}")]
async fn exit_code(w: &mut World, code: i32) {
    assert_eq!(w.code, Some(code), "stderr: {}", w.stderr);
}

#[then(expr = "stdout is {string}")]
async fn stdout_is(w: &mut World, expected: String) {
    assert_eq!(w.stdout.trim_end_matches('\n'), expected);
}

#[then(expr = "claude was run non-interactively with {string}")]
async fn claude_was_run_with(w: &mut World, prompt: String) {
    let args = std::fs::read_to_string(w.claude_file("args")).expect("claude was not run");
    let args: Vec<&str> = args.split_whitespace().collect();
    assert_eq!(args[..2], ["-p", prompt.as_str()], "claude arguments: {args:?}");
}

#[given(expr = "a fake claude that says {string} and exits with {int}")]
async fn fake_claude_says_and_exits(w: &mut World, text: String, code: i32) {
    w.fake_claude(&format!("echo '{}'\nexit {code}", text_event(&text)));
}

#[then("stderr is empty")]
async fn stderr_is_empty(w: &mut World) {
    assert_eq!(w.stderr, "");
}

/// The fake claude counts its runs.
#[then(expr = "claude was run {int} time")]
async fn claude_was_run_times(w: &mut World, times: usize) {
    let runs = std::fs::read_to_string(w.claude_file("runs")).expect("claude was not run");
    assert_eq!(runs.lines().count(), times, "runs: {runs}");
}

#[then(expr = "stderr mentions {string}")]
async fn stderr_mentions(w: &mut World, expected: String) {
    assert!(w.stderr.contains(&expected), "stderr: {}", w.stderr);
}

const PROJECT: &str = env!("CARGO_MANIFEST_DIR");

#[then(expr = "the project has a claude skill called {string}")]
async fn has_skill(_: &mut World, name: String) {
    let path = format!("{PROJECT}/.claude/skills/{name}/SKILL.md");
    let skill = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{path}: {e}"));
    assert!(skill.contains(&format!("name: {name}\n")), "{path} does not name the skill");
}

/// Every file of the project's skill is in the directory, with the same content, and the
/// directory holds nothing else.
#[then(expr = "the directory {string} is a copy of the project's claude skill {string}")]
async fn is_copy_of_skill(w: &mut World, dir: String, name: String) {
    let relative = |root: &std::path::Path| {
        let mut files = Vec::new();
        project_files(root, &mut files);
        let mut files: Vec<(PathBuf, Vec<u8>)> = files
            .iter()
            .map(|file| {
                let path = file.strip_prefix(root).expect("file outside its root").to_path_buf();
                (path, std::fs::read(file).expect("failed to read file"))
            })
            .collect();
        files.sort();
        files
    };
    let skill = relative(&std::path::Path::new(PROJECT).join(".claude/skills").join(&name));
    assert!(!skill.is_empty(), "the project's skill {name} has no files");
    let copy = w.dir().join(&dir);
    assert!(copy.is_dir(), "{dir} is not a directory");
    let copy = relative(&copy);
    let paths = |files: &[(PathBuf, Vec<u8>)]| files.iter().map(|(path, _)| path.clone()).collect::<Vec<_>>();
    assert_eq!(paths(&copy), paths(&skill), "{dir} does not hold the files of the skill {name}");
    for ((path, copied), (_, original)) in copy.iter().zip(&skill) {
        assert!(copied == original, "{dir}/{} differs from the project's", path.display());
    }
}

/// The PreToolUse hook commands the project's claude settings register for `tool`.
fn hook_commands(tool: &str) -> Vec<String> {
    let settings = std::fs::read_to_string(format!("{PROJECT}/.claude/settings.json"))
        .expect("failed to read claude settings");
    let settings: serde_json::Value = serde_json::from_str(&settings).expect("invalid settings");
    let mut commands = Vec::new();
    for entry in settings["hooks"]["PreToolUse"].as_array().into_iter().flatten() {
        let matcher = entry["matcher"].as_str().unwrap_or_default();
        if matcher.is_empty() || matcher.split('|').any(|m| m == tool) {
            for hook in entry["hooks"].as_array().into_iter().flatten() {
                commands.extend(hook["command"].as_str().map(str::to_string));
            }
        }
    }
    commands
}

impl World {
    /// Records a claude session whose transcript holds `entry`, after a plain prompt.
    fn session(&mut self, entry: Option<serde_json::Value>) {
        let prompt = serde_json::json!({
            "type": "user",
            "message": {"role": "user", "content": "please tidy up the generate skill"}
        });
        let mut transcript = format!("{prompt}\n");
        if let Some(entry) = entry {
            transcript.push_str(&format!("{entry}\n"));
        }
        let path = self.dir().join("transcript.jsonl");
        std::fs::write(&path, transcript).expect("failed to write transcript");
        self.transcript = Some(path);
    }
}

#[given("claude is running no skill")]
async fn running_no_skill(w: &mut World) {
    w.session(None);
}

/// The user started the skill as a slash command.
#[given(expr = "claude is running the {string} skill")]
async fn running_skill(w: &mut World, skill: String) {
    w.session(Some(serde_json::json!({
        "type": "user",
        "message": {
            "role": "user",
            "content": format!(
                "<command-message>{skill}</command-message>\n<command-name>/{skill}</command-name>"
            )
        }
    })));
}

/// Claude started the skill itself, with its Skill tool.
#[given(expr = "claude is running the {string} skill, started by the tool")]
async fn running_skill_by_tool(w: &mut World, skill: String) {
    w.session(Some(serde_json::json!({
        "type": "assistant",
        "message": {
            "role": "assistant",
            "content": [{"type": "tool_use", "id": "toolu_1", "name": "Skill", "input": {"skill": skill}}]
        }
    })));
}

/// Runs the hooks claude would run before using `tool` on `file`, as claude runs them.
#[when(expr = "claude tries to {string} the file {string}")]
async fn claude_tries(w: &mut World, tool: String, file: String) {
    let path_key = if tool == "NotebookEdit" { "notebook_path" } else { "file_path" };
    let input = serde_json::json!({
        "hook_event_name": "PreToolUse",
        "cwd": PROJECT,
        "transcript_path": w.transcript,
        "tool_name": tool,
        "tool_input": {path_key: format!("{PROJECT}/{file}")}
    });
    w.run_hooks(&hook_commands(&tool), &input);
}

impl World {
    /// Runs hook commands with `input` on stdin, stopping at the first that blocks.
    fn run_hooks(&mut self, commands: &[String], input: &serde_json::Value) {
        self.code = Some(0);
        for command in commands {
            let mut child = Command::new("sh")
                .args(["-c", command])
                .env("CLAUDE_PROJECT_DIR", PROJECT)
                // The hooks are run by the gg under test, not by the last build's.
                .env("GG_BIN", env!("CARGO_BIN_EXE_gg"))
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .spawn()
                .expect("failed to start hook");
            let _ = child.stdin.take().expect("no stdin").write_all(input.to_string().as_bytes());
            let out = child.wait_with_output().expect("failed to wait for hook");
            self.stderr = String::from_utf8_lossy(&out.stderr).into_owned();
            self.code = out.status.code();
            if self.code != Some(0) {
                break;
            }
        }
    }
}

/// The Stop hook commands a project skill registers in its frontmatter.
fn skill_stop_hook_commands(name: &str) -> Vec<String> {
    let path = format!("{PROJECT}/.claude/skills/{name}/SKILL.md");
    let skill = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{path}: {e}"));
    let frontmatter = skill.split("---\n").nth(1).expect("the skill has no frontmatter");
    let stop = frontmatter.split("\n  Stop:\n").nth(1).unwrap_or_default();
    stop.lines()
        .filter_map(|line| line.trim().strip_prefix("command:"))
        .map(|command| command.trim().trim_matches('\'').to_string())
        .collect()
}

/// Runs the hooks claude would run when the skill is about to stop with the docstring as
/// its final message, as claude runs them.
#[when(expr = "the claude skill {string} outputs:")]
async fn skill_outputs(w: &mut World, name: String, step: &Step) {
    let output = docstring(step);
    assert!(!output.contains("<output>"), "the outline's example was not filled in");
    let input = serde_json::json!({
        "hook_event_name": "Stop",
        "cwd": PROJECT,
        "stop_hook_active": false,
        "last_assistant_message": output.trim_end()
    });
    let commands = skill_stop_hook_commands(&name);
    assert!(!commands.is_empty(), "the skill {name} has no Stop hook");
    w.run_hooks(&commands, &input);
}

/// Exit code 2 is how a hook blocks a tool call, or claude from stopping.
#[then("the hook blocks it")]
async fn hook_blocks(w: &mut World) {
    assert_eq!(w.code, Some(2), "stderr: {}", w.stderr);
}

#[then("the hook allows it")]
async fn hook_allows(w: &mut World) {
    assert_eq!(w.code, Some(0), "stderr: {}", w.stderr);
}

/// The position of a numbered step heading, such as "### 2. Generate bdds", in a skill.
fn step_position(skill: &str, step: &str) -> usize {
    skill
        .lines()
        .position(|line| line.starts_with('#') && line.ends_with(step))
        .unwrap_or_else(|| panic!("the skill has no step {step:?}"))
}

#[then(expr = "the claude skill {string} has the step {string} before the step {string}")]
async fn skill_step_order(_: &mut World, name: String, first: String, second: String) {
    let path = format!("{PROJECT}/.claude/skills/{name}/SKILL.md");
    let skill = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{path}: {e}"));
    assert!(step_position(&skill, &first) < step_position(&skill, &second));
}

#[then(expr = "the claude skill {string} mentions {string}")]
async fn skill_mentions(_: &mut World, name: String, text: String) {
    let path = format!("{PROJECT}/.claude/skills/{name}/SKILL.md");
    let skill = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{path}: {e}"));
    assert!(skill.contains(&text), "{path} does not mention {text:?}");
}

/// Asks make to print the commands a task would run, without running them.
#[when(expr = "I ask make what {string} would run")]
async fn make_dry_run(w: &mut World, line: String) {
    let mut words = line.split_whitespace();
    assert_eq!(words.next(), Some("make"), "command must start with make");
    let out = Command::new("make")
        .arg("--dry-run")
        .args(words)
        .current_dir(PROJECT)
        .output()
        .expect("failed to run make");
    w.stdout = String::from_utf8_lossy(&out.stdout).into_owned();
    w.stderr = String::from_utf8_lossy(&out.stderr).into_owned();
    w.code = out.status.code();
}

/// The flake's default package is built from the cargo package, whose binary it installs.
#[then(expr = "the project's nix build is of the rust package {string}")]
async fn nix_builds_package(_: &mut World, name: String) {
    let flake = std::fs::read_to_string(format!("{PROJECT}/flake.nix")).expect("the project has no flake");
    assert!(flake.contains("default = pkgs.rustPlatform.buildRustPackage"), "flake.nix does not build a rust package");
    let cargo = std::fs::read_to_string(format!("{PROJECT}/Cargo.toml")).expect("the project has no Cargo.toml");
    assert!(cargo.contains(&format!("[package]\nname = \"{name}\"\n")), "Cargo.toml is not of the package {name}");
    assert_eq!(env!("CARGO_BIN_EXE_gg").rsplit('/').next(), Some(name.as_str()));
}

#[then(expr = "make would run {string}")]
async fn make_would_run(w: &mut World, command: String) {
    assert!(w.stdout.lines().any(|line| line.trim() == command), "make would run: {}", w.stdout);
}

impl World {
    /// The lockfile gg keeps in the project directory.
    fn lockfile(&mut self) -> serde_json::Value {
        let lock = std::fs::read_to_string(self.dir().join("specs.lock")).expect("no lockfile");
        serde_json::from_str(&lock).expect("the lockfile is not json")
    }

    /// The specHash the lockfile `lock` holds for an item.
    fn spec_hash(lock: &serde_json::Value, file: &str, number: &str) -> String {
        let specs = lock["specs"].as_array().expect("the lockfile has no specs");
        let spec = specs
            .iter()
            .find(|spec| spec["specFile"] == file && spec["specNumber"] == number)
            .unwrap_or_else(|| panic!("{file} {number} is not in the lockfile: {lock}"));
        spec["specHash"].as_str().expect("specHash is not a string").to_string()
    }
}

/// The rows of a step's table, each as its cells joined with a space.
fn rows(step: &Step) -> Vec<String> {
    let table = step.table.as_ref().expect("step needs a table");
    table.rows.iter().map(|row| row.join(" ")).collect()
}

#[then("the lockfile locks the items:")]
async fn lockfile_locks(w: &mut World, step: &Step) {
    let lock = w.lockfile();
    let specs = lock["specs"].as_array().expect("the lockfile has no specs");
    let locked: Vec<String> = specs
        .iter()
        .map(|spec| format!("{} {}", spec["specFile"].as_str().unwrap(), spec["specNumber"].as_str().unwrap()))
        .collect();
    assert_eq!(locked, rows(step), "lockfile: {lock}");
}

/// Checks the lockfile against the schema in specs/features/gg/state.md 2.1.
#[then("the lockfile matches the lockfile schema")]
async fn lockfile_matches_schema(w: &mut World) {
    let lock = w.lockfile();
    let object = lock.as_object().expect("the lockfile is not an object");
    assert_eq!(object.keys().collect::<Vec<_>>(), ["specs"], "lockfile: {lock}");
    let specs = lock["specs"].as_array().expect("specs is not an array");
    assert!(!specs.is_empty(), "the lockfile holds no specs");
    for spec in specs {
        let spec = spec.as_object().expect("a spec is not an object");
        let mut keys: Vec<&str> = spec.keys().map(String::as_str).collect();
        keys.sort();
        assert_eq!(keys, ["specFile", "specHash", "specNumber"], "lockfile: {lock}");
        assert!(spec.values().all(|value| value.is_string()), "lockfile: {lock}");
    }
}

#[when("I remember the lockfile")]
async fn remember_lockfile(w: &mut World) {
    w.remembered = Some(w.lockfile());
}

#[then("the lockfile is as I remembered it")]
async fn lockfile_as_remembered(w: &mut World) {
    assert_eq!(Some(w.lockfile()), w.remembered);
}

/// The fake claude counts its runs.
#[then("claude was not run")]
async fn claude_was_not_run(w: &mut World) {
    assert!(!w.claude_file("runs").exists(), "claude was run");
}

#[then(expr = "the specHash of {string} item {string} has changed")]
async fn spec_hash_changed(w: &mut World, file: String, number: String) {
    let before = World::spec_hash(w.remembered.as_ref().expect("no lockfile remembered"), &file, &number);
    assert_ne!(World::spec_hash(&w.lockfile(), &file, &number), before);
}

#[then(expr = "the specHash of {string} item {string} has not changed")]
async fn spec_hash_not_changed(w: &mut World, file: String, number: String) {
    let before = World::spec_hash(w.remembered.as_ref().expect("no lockfile remembered"), &file, &number);
    assert_eq!(World::spec_hash(&w.lockfile(), &file, &number), before);
}

/// Runs the command the skill uses to find the specs that have drifted, in the scenario's
/// project directory, as claude runs it: the command is the one the skill names.
#[when(expr = "the claude skill {string} looks for the specs that have drifted with {string}")]
async fn skill_lists_specs(w: &mut World, name: String, line: String) {
    skill_mentions(w, name, format!("\n{}\n", line.replacen("gg", "result/bin/gg", 1))).await;
    run(w, line).await;
}

/// The rows of the table on stdout, after its head and without its summary, whose state
/// the skill lints: the states are the ones the skill names.
fn drifted(w: &World) -> Vec<Vec<String>> {
    assert_eq!(w.code, Some(0), "stderr: {}", w.stderr);
    let rows = w.stdout.lines().skip(1).map(|line| line.split_whitespace().map(str::to_string).collect::<Vec<_>>());
    rows.filter(|row| row.len() == 3 && ["added", "modified"].contains(&row[2].as_str())).collect()
}

#[then(expr = "the claude skill {string} lints the specs:")]
async fn specs_to_lint(w: &mut World, name: String, step: &Step) {
    skill_mentions(w, name, "The rows whose state is `added` or `modified` have drifted".to_string()).await;
    let expected: Vec<Vec<String>> = rows(step).iter().map(|row| row.split_whitespace().map(str::to_string).collect()).collect();
    assert_eq!(drifted(w), expected, "stdout: {}", w.stdout);
}

#[then(expr = "the claude skill {string} has no specs to lint")]
async fn no_specs_to_lint(w: &mut World, name: String) {
    skill_mentions(w, name, "If no row is `added` or `modified`, nothing has drifted: output `[]` and stop.".to_string()).await;
    assert_eq!(drifted(w), Vec::<Vec<String>>::new(), "stdout: {}", w.stdout);
}

/// The project's files, leaving out what git does and what builds leave behind.
fn project_files(dir: &std::path::Path, files: &mut Vec<PathBuf>) {
    for entry in std::fs::read_dir(dir).expect("failed to read dir").flatten() {
        let (path, name) = (entry.path(), entry.file_name());
        if path.is_symlink() || [".git", "target", "result"].iter().any(|skip| name == *skip) {
            continue;
        }
        if path.is_dir() {
            project_files(&path, files);
        } else {
            files.push(path);
        }
    }
}

/// The extensions of files written in a scripting language.
const SCRIPTS: [&str; 12] = ["sh", "bash", "zsh", "fish", "py", "rb", "pl", "js", "mjs", "ts", "lua", "ps1"];

/// A script is a file in a scripting language, or one that names its interpreter.
#[then("no file of the project is a script")]
async fn no_scripts(_: &mut World) {
    let mut files = Vec::new();
    project_files(std::path::Path::new(PROJECT), &mut files);
    assert!(!files.is_empty(), "the project has no files");
    for file in files {
        let extension = file.extension().and_then(|extension| extension.to_str()).unwrap_or_default();
        assert!(!SCRIPTS.contains(&extension), "{} is a script", file.display());
        let content = std::fs::read(&file).expect("failed to read file");
        assert!(!content.starts_with(b"#!"), "{} is a script", file.display());
    }
}

/// The hooks claude is told to run, in the project's settings or a skill, as lines.
fn hook_lines() -> Vec<String> {
    let mut files = Vec::new();
    project_files(&std::path::Path::new(PROJECT).join(".claude"), &mut files);
    let named = |file: &&PathBuf| file.ends_with("settings.json") || file.ends_with("SKILL.md");
    let contents = files.iter().filter(named).map(|file| std::fs::read_to_string(file).expect("failed to read file"));
    let lines = contents.flat_map(|content| content.lines().map(str::to_string).collect::<Vec<_>>());
    lines.filter(|line| line.trim_start().trim_start_matches('"').starts_with("command")).collect()
}

#[then("every claude hook of the project is run by gg")]
async fn hooks_run_gg(_: &mut World) {
    let hooks = hook_lines();
    assert!(hooks.len() >= 2, "hooks: {hooks:?}");
    for hook in hooks {
        let gg = "\"${GG_BIN:-$CLAUDE_PROJECT_DIR/result/bin/gg}\" hook ";
        assert!(hook.replace("\\\"", "\"").contains(gg), "{hook} is not run by gg");
    }
}

/// The project's claude skills, by name.
fn skills() -> Vec<String> {
    let dirs = std::fs::read_dir(format!("{PROJECT}/.claude/skills")).expect("the project has no skills");
    dirs.flatten().map(|dir| dir.file_name().to_string_lossy().into_owned()).collect()
}

/// The value of a field in the frontmatter of a skill.
fn frontmatter_field(skill: &str, field: &str) -> Option<String> {
    let frontmatter = skill.strip_prefix("---\n")?.split("\n---\n").next()?;
    let value = frontmatter.lines().find_map(|line| line.strip_prefix(&format!("{field}: ")))?;
    Some(value.trim().to_string())
}

/// Checks each skill against the specification at agentskills.io: a SKILL.md whose
/// frontmatter names the skill as its directory does and describes it.
#[then("every claude skill of the project has a name and a description in the agentskills.io format")]
async fn skills_follow_format(_: &mut World) {
    let skills = skills();
    assert!(skills.len() >= 2, "skills: {skills:?}");
    for name in skills {
        let path = format!("{PROJECT}/.claude/skills/{name}/SKILL.md");
        let skill = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{path}: {e}"));
        assert_eq!(frontmatter_field(&skill, "name").as_deref(), Some(name.as_str()), "{path}");
        let valid = |c: char| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-';
        assert!(name.len() <= 64 && name.chars().all(valid), "{path}: invalid name");
        assert!(!name.starts_with('-') && !name.ends_with('-') && !name.contains("--"), "{path}: invalid name");
        let description = frontmatter_field(&skill, "description").unwrap_or_default();
        assert!(!description.is_empty() && description.chars().count() <= 1024, "{path}: invalid description");
    }
}

/// Checks each skill's evals against the format at agentskills.io: `evals/evals.json`
/// naming the skill, each eval with an id, a prompt, an expected output and assertions.
#[then("every claude skill of the project has evals in the agentskills.io format")]
async fn skills_have_evals(_: &mut World) {
    for name in skills() {
        let path = format!("{PROJECT}/.claude/skills/{name}/evals/evals.json");
        let evals = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{path}: {e}"));
        let evals: serde_json::Value = serde_json::from_str(&evals).unwrap_or_else(|e| panic!("{path}: {e}"));
        assert_eq!(evals["skill_name"], name.as_str(), "{path}");
        let evals = evals["evals"].as_array().unwrap_or_else(|| panic!("{path}: no evals"));
        assert!(!evals.is_empty(), "{path}: no evals");
        let mut ids = Vec::new();
        for eval in evals {
            assert!(eval["id"].is_u64() && !ids.contains(&&eval["id"]), "{path}: {eval}");
            ids.push(&eval["id"]);
            for text in ["prompt", "expected_output"] {
                assert!(eval[text].as_str().is_some_and(|text| !text.trim().is_empty()), "{path}: {eval}");
            }
            let assertions = eval["assertions"].as_array().unwrap_or_else(|| panic!("{path}: {eval}"));
            assert!(!assertions.is_empty() && assertions.iter().all(|a| a.is_string()), "{path}: {eval}");
        }
    }
}

/// Checks each skill discloses progressively, as agentskills.io describes it: a SKILL.md
/// short enough to load whole, with the skill's other files linked from it to load on demand.
#[then("every claude skill of the project keeps its instructions short and links the files that hold its details")]
async fn skills_disclose_progressively(_: &mut World) {
    for name in skills() {
        let dir = PathBuf::from(format!("{PROJECT}/.claude/skills/{name}"));
        let skill = std::fs::read_to_string(dir.join("SKILL.md")).expect("the skill has no SKILL.md");
        assert!(skill.lines().count() <= 500, "{name}: SKILL.md is longer than 500 lines");
        let mut files = Vec::new();
        project_files(&dir, &mut files);
        for file in files {
            let file = file.strip_prefix(&dir).expect("file outside the skill").to_string_lossy().into_owned();
            // The evals test the skill; they are not part of its instructions.
            if file == "SKILL.md" || file.starts_with("evals/") {
                continue;
            }
            assert!(skill.contains(&file), "{name}: SKILL.md does not link {file}");
        }
    }
}

/// Checks stdout against the specification at agentskills.io, as the project's own skills
/// are checked: frontmatter naming and describing the skill, then its instructions.
#[then(expr = "stdout is a skill called {string} in the agentskills.io format")]
async fn stdout_is_skill(w: &mut World, name: String) {
    assert_eq!(frontmatter_field(&w.stdout, "name").as_deref(), Some(name.as_str()), "stdout: {}", w.stdout);
    let description = frontmatter_field(&w.stdout, "description").unwrap_or_default();
    assert!(!description.is_empty() && description.chars().count() <= 1024, "invalid description: {description}");
    let body = w.stdout.split("\n---\n").nth(1).unwrap_or_default();
    assert!(body.contains(&format!("# {name}\n")), "the skill has no instructions: {}", w.stdout);
}

/// The commands gg's help lists: the first word of each line under "Commands:" that is
/// not the rest of the line before it, which is indented further.
fn listed_commands(help: &str) -> Vec<String> {
    let commands = help.split("Commands:\n").nth(1).unwrap_or_default();
    let lines = commands.lines().take_while(|line| line.starts_with("  "));
    let named = lines.filter(|line| !line.starts_with("   "));
    named.filter_map(|line| line.split_whitespace().next()).map(str::to_string).collect()
}

#[then(expr = "every command gg lists is a command of the skill {string} outputs")]
async fn skill_has_listed_commands(w: &mut World, line: String) {
    let commands = listed_commands(&w.stderr);
    assert!(commands.len() >= 4, "gg lists: {commands:?}; stderr: {}", w.stderr);
    run(w, line).await;
    for command in commands.iter().filter(|command| *command != "help") {
        assert!(w.stdout.contains(&format!("\n### `gg {command}")), "the skill has no command {command}: {}", w.stdout);
    }
}

#[then(expr = "the project depends on the rust library {string}")]
async fn depends_on(_: &mut World, library: String) {
    let cargo = std::fs::read_to_string(format!("{PROJECT}/Cargo.toml")).expect("the project has no Cargo.toml");
    let dependencies = cargo.split("[dependencies]\n").nth(1).unwrap_or_default();
    let dependencies = dependencies.split("\n[").next().unwrap_or_default();
    assert!(dependencies.lines().any(|line| line.starts_with(&format!("{library} = "))), "Cargo.toml: {dependencies}");
}

#[then("the project's nix flake has a development shell and a package")]
async fn flake_has_shell_and_package(_: &mut World) {
    let flake = std::fs::read_to_string(format!("{PROJECT}/flake.nix")).expect("the project has no flake");
    for output in ["devShells = ", "packages = "] {
        assert!(flake.contains(output), "flake.nix has no {output}");
    }
    assert!(std::path::Path::new(&format!("{PROJECT}/flake.lock")).exists(), "the flake is not locked");
}

#[then("every bdd of the project is a gherkin feature")]
async fn bdds_are_gherkin(_: &mut World) {
    let mut files = Vec::new();
    project_files(&std::path::Path::new(PROJECT).join("tests/bdd/features"), &mut files);
    assert!(!files.is_empty(), "the project has no bdds");
    for file in files {
        assert_eq!(file.extension().and_then(|extension| extension.to_str()), Some("feature"), "{}", file.display());
        let feature = cucumber::gherkin::Feature::parse_path(&file, cucumber::gherkin::GherkinEnv::default());
        assert!(feature.is_ok(), "{} is not gherkin: {feature:?}", file.display());
    }
}

#[tokio::main]
async fn main() {
    World::cucumber()
        .fail_on_skipped()
        .run_and_exit(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/bdd/features"))
        .await;
}
