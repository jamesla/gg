//! The claude hooks of the project, which claude runs as `gg hook <name>` with the hook's
//! input, as json, on stdin. A hook that returns an error blocks what claude was about to
//! do, and the error tells claude why.

use std::path::{Component, Path, PathBuf};

use serde_json::Value;

use crate::lint;

/// Directories of the project claude may never write to.
const NEVER: [&str; 1] = ["specs"];
/// Directories of the project only the generate skill may write to.
const GENERATE_ONLY: [&str; 2] = ["tests/bdd", "src"];
/// The skill that may write to the `GENERATE_ONLY` directories.
const SKILL: &str = "generate";

/// The path without its `.` and `..` parts and, as far as it exists, without symlinks, so
/// that two ways of naming one file come out the same.
fn resolve(path: &Path) -> PathBuf {
    let mut normal = PathBuf::new();
    for component in path.components() {
        match component {
            Component::ParentDir => drop(normal.pop()),
            Component::CurDir => {}
            other => normal.push(other),
        }
    }
    let real = |ancestor: &Path| {
        let rest = normal.strip_prefix(ancestor).unwrap_or(&normal);
        ancestor.canonicalize().ok().map(|real| real.join(rest))
    };
    normal.ancestors().find_map(real).unwrap_or_else(|| normal.clone())
}

/// The texts a message's content holds, leaving out tool calls and their results.
fn texts(content: &Value) -> Vec<&str> {
    match content {
        Value::String(text) => vec![text],
        Value::Array(blocks) => {
            let typed = blocks.iter().filter(|block| block["type"] == "text");
            typed.filter_map(|block| block["text"].as_str()).collect()
        }
        _ => vec![],
    }
}

/// True when the transcript entry starts the generate skill: the user ran it as a slash
/// command, or claude started it with its Skill tool.
fn invokes_generate(entry: &Value) -> bool {
    let content = &entry["message"]["content"];
    match entry["type"].as_str() {
        Some("user") => {
            let command = format!("<command-name>/{SKILL}</command-name>");
            texts(content).iter().any(|text| text.contains(&command))
        }
        Some("assistant") => {
            let starts = |block: &Value| {
                block["type"] == "tool_use" && block["name"] == "Skill" && block["input"]["skill"] == SKILL
            };
            content.as_array().into_iter().flatten().any(starts)
        }
        _ => false,
    }
}

/// True when the generate skill was started in the session the transcript file records.
fn in_generate_skill(transcript: Option<&str>) -> bool {
    let transcript = transcript.and_then(|path| std::fs::read(path).ok()).unwrap_or_default();
    let transcript = String::from_utf8_lossy(&transcript);
    let mut entries = transcript.lines().filter_map(|line| serde_json::from_str::<Value>(line).ok());
    entries.any(|entry| invokes_generate(&entry))
}

/// The PreToolUse hook restricting where claude may write. `input` is the hook's input and
/// `project_dir` the project directory claude names in its environment; without it, the
/// directory the input says claude works in.
pub fn prevent_writes(input: &str, project_dir: Option<&str>) -> Result<(), String> {
    let data: Value = serde_json::from_str(input).unwrap_or_default();
    let tool_input = &data["tool_input"];
    let path = tool_input["file_path"].as_str().or(tool_input["notebook_path"].as_str());
    let Some(path) = path.filter(|path| !path.is_empty()) else {
        return Ok(());
    };
    let root = Path::new(project_dir.or(data["cwd"].as_str()).unwrap_or("."));
    let target = resolve(&root.join(path));
    let holds_target = |dir: &&&str| target.starts_with(resolve(&root.join(dir)));
    if let Some(dir) = NEVER.iter().find(holds_target) {
        return Err(format!("{dir}/ is protected: claude may not write to it"));
    }
    match GENERATE_ONLY.iter().find(holds_target) {
        Some(dir) if !in_generate_skill(data["transcript_path"].as_str()) => {
            Err(format!("{dir}/ is protected: only the generate skill may write to it"))
        }
        _ => Ok(()),
    }
}

/// The Stop hook of the lint skill: claude's final message, the skill's output, has to
/// match the schema of lint's output. `input` is the hook's input.
pub fn lint_output(input: &str) -> Result<(), String> {
    let data: Value = serde_json::from_str(input).unwrap_or_default();
    let Some(message) = data["last_assistant_message"].as_str() else {
        return Ok(());
    };
    let errors = match serde_json::from_str::<Value>(message) {
        Ok(output) => lint::schema_errors(&output),
        Err(e) => vec![format!("output is not json: {e}")],
    };
    if errors.is_empty() {
        return Ok(());
    }
    let errors: Vec<String> = errors.iter().map(|error| format!("\n- {error}")).collect();
    Err(format!(
        "lint output must be only a JSON array matching the lint skill's schema.json, \
         with no other text and no code fence:{}",
        errors.concat()
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::sync::atomic::{AtomicUsize, Ordering};

    /// Creates a new empty directory for one test, named without symlinks.
    fn temp_dir() -> PathBuf {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let dir = std::env::temp_dir().join(format!(
            "gg-hook-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir.canonicalize().unwrap()
    }

    #[test]
    fn resolve_drops_dots_and_symlinks() {
        let root = temp_dir();
        std::fs::create_dir_all(root.join("real")).unwrap();
        std::os::unix::fs::symlink(root.join("real"), root.join("link")).unwrap();
        assert_eq!(resolve(&root.join("real/../real/./a.md")), root.join("real/a.md"));
        assert_eq!(resolve(&root.join("link/new/a.md")), root.join("real/new/a.md"));
        assert_eq!(resolve(&root.join("real")), root.join("real"));
        assert_eq!(resolve(Path::new("no-such-dir/../no-such-dir/a.md")), Path::new("no-such-dir/a.md"));
    }

    #[test]
    fn texts_are_what_was_typed() {
        assert_eq!(texts(&json!("hello")), ["hello"]);
        let blocks = json!([
            {"type": "text", "text": "one"},
            {"type": "tool_result", "text": "two", "content": "three"},
            {"type": "text"},
            "four",
        ]);
        assert_eq!(texts(&blocks), ["one"]);
        assert!(texts(&json!(null)).is_empty());
    }

    fn user(content: Value) -> Value {
        json!({"type": "user", "message": {"role": "user", "content": content}})
    }

    fn skill_call(skill: &str) -> Value {
        let call = json!({"type": "tool_use", "name": "Skill", "input": {"skill": skill}});
        json!({"type": "assistant", "message": {"role": "assistant", "content": [call]}})
    }

    #[test]
    fn the_generate_skill_is_started_by_the_user_or_by_claude() {
        assert!(invokes_generate(&user(json!("<command-name>/generate</command-name>"))));
        assert!(invokes_generate(&user(json!([{"type": "text", "text": "<command-name>/generate</command-name>"}]))));
        assert!(invokes_generate(&skill_call("generate")));
        assert!(!invokes_generate(&user(json!("<command-name>/lint</command-name>"))));
        assert!(!invokes_generate(&user(json!("please generate"))));
        assert!(!invokes_generate(&user(json!([{"type": "tool_result", "content": "<command-name>/generate</command-name>"}]))));
        assert!(!invokes_generate(&skill_call("lint")));
        assert!(!invokes_generate(&json!({"type": "assistant", "message": {"content": "generate"}})));
        assert!(!invokes_generate(&json!({"type": "system", "message": {"content": "<command-name>/generate</command-name>"}})));
        assert!(!invokes_generate(&json!("generate")));
    }

    /// Writes a transcript holding `entries` after a line that is not json.
    fn transcript(entries: &[Value]) -> String {
        let path = temp_dir().join("transcript.jsonl");
        let lines: Vec<String> = entries.iter().map(|entry| format!("{entry}\n")).collect();
        std::fs::write(&path, format!("not json\n{}", lines.concat())).unwrap();
        path.to_str().unwrap().to_string()
    }

    #[test]
    fn the_transcript_tells_whether_the_generate_skill_runs() {
        let plain = user(json!("tidy up the generate skill"));
        assert!(in_generate_skill(Some(&transcript(&[plain.clone(), skill_call("generate")]))));
        assert!(!in_generate_skill(Some(&transcript(&[plain, skill_call("lint")]))));
        assert!(!in_generate_skill(Some("/nonexistent/transcript.jsonl")));
        assert!(!in_generate_skill(None));
    }

    /// The hook's input when claude is about to write `path`, named by `key`.
    fn write_of(key: &str, path: &str, transcript: Option<&str>) -> String {
        json!({"tool_input": {key: path}, "transcript_path": transcript}).to_string()
    }

    #[test]
    fn claude_may_never_write_to_specs() {
        let root = temp_dir();
        let dir = root.to_str();
        let generating = transcript(&[skill_call("generate")]);
        let blocked = Err("specs/ is protected: claude may not write to it".to_string());
        assert_eq!(prevent_writes(&write_of("file_path", "specs/a.md", None), dir), blocked);
        assert_eq!(prevent_writes(&write_of("notebook_path", "specs/a.ipynb", None), dir), blocked);
        assert_eq!(prevent_writes(&write_of("file_path", "src/../specs/a.md", None), dir), blocked);
        assert_eq!(prevent_writes(&write_of("file_path", "specs", None), dir), blocked);
        assert_eq!(prevent_writes(&write_of("file_path", "specs/a.md", Some(&generating)), dir), blocked);
        let absolute = root.join("specs/a.md");
        assert_eq!(prevent_writes(&write_of("file_path", absolute.to_str().unwrap(), None), dir), blocked);
    }

    #[test]
    fn only_the_generate_skill_may_write_to_src_and_the_bdds() {
        let root = temp_dir();
        let dir = root.to_str();
        let generating = transcript(&[skill_call("generate")]);
        let linting = transcript(&[skill_call("lint")]);
        for (path, protected) in [("src/main.rs", "src"), ("tests/bdd/a.feature", "tests/bdd")] {
            let blocked = Err(format!("{protected}/ is protected: only the generate skill may write to it"));
            assert_eq!(prevent_writes(&write_of("file_path", path, None), dir), blocked);
            assert_eq!(prevent_writes(&write_of("file_path", path, Some(&linting)), dir), blocked);
            assert_eq!(prevent_writes(&write_of("file_path", path, Some(&generating)), dir), Ok(()));
        }
    }

    #[test]
    fn claude_may_write_everywhere_else() {
        let root = temp_dir();
        let dir = root.to_str();
        for path in ["Cargo.toml", "srcs/main.rs", "tests/other.rs", "/elsewhere/specs/a.md"] {
            assert_eq!(prevent_writes(&write_of("file_path", path, None), dir), Ok(()), "{path}");
        }
        assert_eq!(prevent_writes(&write_of("file_path", "", None), dir), Ok(()));
        assert_eq!(prevent_writes(&write_of("command", "specs/a.md", None), dir), Ok(()));
        assert_eq!(prevent_writes("not json", dir), Ok(()));
    }

    #[test]
    fn the_project_directory_falls_back_to_where_claude_works() {
        let root = temp_dir();
        let input = json!({"cwd": root, "tool_input": {"file_path": root.join("specs/a.md")}});
        assert!(prevent_writes(&input.to_string(), None).is_err());
        assert!(prevent_writes(&input.to_string(), Some("/elsewhere")).is_ok());
        assert!(prevent_writes(&write_of("file_path", "specs/a.md", None), None).is_err());
    }

    fn stop_with(message: &str) -> String {
        json!({"hook_event_name": "Stop", "last_assistant_message": message}).to_string()
    }

    #[test]
    fn lint_output_allows_output_matching_the_schema() {
        assert_eq!(lint_output(&stop_with("[]")), Ok(()));
        let fixes = r#"[{"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": ""}]"#;
        assert_eq!(lint_output(&stop_with(fixes)), Ok(()));
        assert_eq!(lint_output("{}"), Ok(()), "no final message");
        assert_eq!(lint_output("not json"), Ok(()));
    }

    #[test]
    fn lint_output_blocks_other_output_and_says_why() {
        let why = lint_output(&stop_with("PASS")).unwrap_err();
        assert!(why.starts_with("lint output must be only a JSON array matching"), "{why}");
        assert!(why.contains("\n- output is not json: "), "{why}");
        let why = lint_output(&stop_with(r#"[1, {"specFile": "specs/a.md", "specNumber": "1"}]"#)).unwrap_err();
        assert!(why.ends_with(":\n- output[0] must be of type object\n- output[1] is missing suggestedFix"), "{why}");
    }
}
