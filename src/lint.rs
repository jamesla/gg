//! The fixes the claude lint skill suggests: reading them from its json output, showing
//! one and applying one to its file.

use std::path::{Component, Path};

use serde_json::Value;

/// What lint shows before the fixes it suggests.
pub const INTRO: &str = "\
gg will suggest the following fixes.
Fix actions are indicated with the following symbols:
  ~ replace
  - delete
";
/// What lint shows when it suggests no fix.
pub const PASS: &str = "No fixes suggested. Specs pass lint.\n";
/// What lint asks after each fix it shows.
pub const PROMPT: &str = "Accept? (y/n) ";
/// Shown as the offending line when the item is not in its file.
const MISSING: &str = "(not found)";

/// The summary lint ends with: the fixes it changed the specs with, the fixes the user
/// rejected and the items that had passed before, which lint ignored.
pub fn summary(changed: usize, rejected: usize, ignored: usize) -> String {
    format!("Lint: {changed} changed, {rejected} rejected, {ignored} previously passing (ignored).\n")
}

/// One fix suggested by lint, as its output schema describes it.
#[derive(Debug, PartialEq)]
pub struct Fix {
    /// `specFile`: path of the spec file, relative to the project root.
    pub file: String,
    /// `specNumber`: number of the offending item within the file.
    pub number: String,
    /// `suggestedFix`: the line to replace the item with. Empty to delete the item.
    pub suggested: String,
}

/// Reads one item of lint's output.
fn fix(item: &Value) -> Option<Fix> {
    let string = |key: &str| item[key].as_str().map(str::to_string);
    Some(Fix {
        file: string("specFile")?,
        number: string("specNumber").filter(|number| !number.is_empty())?,
        suggested: string("suggestedFix")?,
    })
}

/// Reads lint's json output: an array of fixes.
pub fn parse(text: &str) -> Result<Vec<Fix>, String> {
    let output: Value = serde_json::from_str(text.trim()).map_err(|e| e.to_string())?;
    let items = output.as_array().ok_or("not an array")?;
    let fixes = items.iter().enumerate().map(|(n, item)| fix(item).ok_or(n));
    fixes.collect::<Result<_, _>>().map_err(|n| format!("item {n} is not a fix"))
}

/// The properties of a fix in lint's output: all are required, and there are no others.
const PROPERTIES: [&str; 3] = ["specFile", "specNumber", "suggestedFix"];
/// The patterns the schema of lint's output gives a spec file and an item's number.
const FILE_PATTERN: &str = r"^specs/.+\.md$";
const NUMBER_PATTERN: &str = r"^[0-9]+(\.[0-9]+)*$";

/// True for the number of a spec item, e.g. `1.2.1`.
pub fn is_number(word: &str) -> bool {
    word.split('.').all(|part| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit()))
}

/// True for the path of a spec file, relative to the project root.
fn is_spec_file(path: &str) -> bool {
    let name = path.strip_prefix("specs/").and_then(|rest| rest.strip_suffix(".md"));
    name.is_some_and(|name| !name.is_empty() && !name.contains('\n'))
}

/// The pattern the string `value` of the property `key` has to match, when it does not.
fn mismatch(key: &str, value: &str) -> Option<&'static str> {
    match key {
        "specFile" if !is_spec_file(value) => Some(FILE_PATTERN),
        "specNumber" if !is_number(value) => Some(NUMBER_PATTERN),
        _ => None,
    }
}

/// Why `output` does not match the schema of lint's output: an array of fixes, each an
/// object with the properties in `PROPERTIES`, all strings, and no others. Empty when it
/// matches.
pub fn schema_errors(output: &Value) -> Vec<String> {
    let Some(items) = output.as_array() else {
        return vec!["output must be of type array".to_string()];
    };
    let mut errors = Vec::new();
    for (n, item) in items.iter().enumerate() {
        let Some(item) = item.as_object() else {
            errors.push(format!("output[{n}] must be of type object"));
            continue;
        };
        for key in PROPERTIES {
            match item.get(key).map(|value| value.as_str().map(|value| mismatch(key, value))) {
                None => errors.push(format!("output[{n}] is missing {key}")),
                Some(None) => errors.push(format!("output[{n}].{key} must be of type string")),
                Some(Some(Some(pattern))) => errors.push(format!("output[{n}].{key} must match {pattern}")),
                Some(Some(None)) => {}
            }
        }
        for key in item.keys().filter(|key| !PROPERTIES.contains(&key.as_str())) {
            errors.push(format!("output[{n}] must not have the property {key}"));
        }
    }
    errors
}

/// The number a spec line starts with, after its list or heading markers: `1.2` for
/// `- 1.2 one thing` and `1` for `## 1. usage`.
pub fn number_of(line: &str) -> Option<&str> {
    let markers = |c: char| c.is_whitespace() || matches!(c, '-' | '*' | '#');
    let word = line.trim_start_matches(markers).split_whitespace().next();
    word.map(|word| word.trim_end_matches('.'))
}

impl Fix {
    /// True when the file stays inside the project root.
    pub fn is_safe(&self) -> bool {
        let mut components = Path::new(&self.file).components().peekable();
        components.peek().is_some() && components.all(|c| matches!(c, Component::Normal(_)))
    }

    /// Where the offending item's line is among the lines of its file's content.
    fn at(&self, lines: &[&str]) -> Option<usize> {
        lines.iter().position(|line| number_of(line) == Some(self.number.as_str()))
    }

    /// The offending line: the line of the item in its file's content, if it is there.
    pub fn offending<'a>(&self, content: &'a str) -> Option<&'a str> {
        let lines: Vec<&str> = content.lines().collect();
        self.at(&lines).map(|at| lines[at])
    }

    /// The fix as lint shows it: what will happen to which item, then the offending line
    /// marked with the symbol of the action and, when it is replaced, the line replacing it.
    pub fn show(&self, offending: Option<&str>) -> String {
        let Fix { file, number, .. } = self;
        let offending = offending.map_or(MISSING, str::trim);
        match self.suggested.trim() {
            "" => format!("  # {file} {number} will be deleted\n  - {offending}\n"),
            suggested => format!("  # {file} {number} will be replaced\n  ~ {offending}\n    -> {suggested}\n"),
        }
    }

    /// Applies the fix to its file's content: the offending line is replaced with the
    /// suggested fix, or deleted. Returns `None` when the item is not there.
    pub fn apply(&self, content: &str) -> Option<String> {
        let mut lines: Vec<&str> = content.lines().collect();
        let at = self.at(&lines)?;
        if self.suggested.is_empty() {
            lines.remove(at);
        } else {
            lines[at] = &self.suggested;
        }
        let mut text = lines.join("\n");
        if content.ends_with('\n') && !text.is_empty() {
            text.push('\n');
        }
        Some(text)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fix_of(file: &str, number: &str, suggested: &str) -> Fix {
        Fix {
            file: file.to_string(),
            number: number.to_string(),
            suggested: suggested.to_string(),
        }
    }

    /// A fix to item 1.1 of specs/a.md.
    fn simple(suggested: &str) -> Fix {
        fix_of("specs/a.md", "1.1", suggested)
    }

    #[test]
    fn parse_reads_an_array_of_fixes() {
        assert_eq!(parse(" []\n"), Ok(vec![]));
        let output = r#"[
            {"specFile": "specs/a.md", "specNumber": "1.1", "suggestedFix": "- 1.1 one"},
            {"specFile": "specs/b.md", "specNumber": "2", "suggestedFix": ""}
        ]"#;
        assert_eq!(
            parse(output),
            Ok(vec![fix_of("specs/a.md", "1.1", "- 1.1 one"), fix_of("specs/b.md", "2", "")])
        );
    }

    #[test]
    fn parse_rejects_what_is_not_an_array_of_fixes() {
        assert!(parse("PASS").is_err());
        assert_eq!(parse("{}"), Err("not an array".to_string()));
        let item = |skip: &str| {
            let mut item = serde_json::json!({"specFile": "a", "specNumber": "1", "suggestedFix": "y"});
            item.as_object_mut().unwrap().remove(skip);
            format!("[{item}]")
        };
        assert!(parse(&item("none")).is_ok());
        for key in ["specFile", "specNumber", "suggestedFix"] {
            assert_eq!(parse(&item(key)), Err("item 0 is not a fix".to_string()), "without {key}");
        }
        let (valid, empty) = (item("none"), item("none").replace("\"1\"", "\"\""));
        let both = format!("{},{}", valid.trim_end_matches(']'), empty.trim_start_matches('['));
        assert_eq!(parse(&both), Err("item 1 is not a fix".to_string()));
    }

    #[test]
    fn is_number_tells_item_numbers_from_words() {
        assert!(is_number("1"));
        assert!(is_number("1.10.2"));
        assert!(!is_number(""));
        assert!(!is_number("specs"));
        assert!(!is_number("1..2"));
        assert!(!is_number("1.a"));
    }

    #[test]
    fn is_spec_file_tells_spec_files_from_other_paths() {
        assert!(is_spec_file("specs/a.md"));
        assert!(is_spec_file("specs/features/gg/lint.md"));
        assert!(!is_spec_file("specs/.md"));
        assert!(!is_spec_file("specs/a.txt"));
        assert!(!is_spec_file("README.md"));
        assert!(!is_spec_file("specs/a\n.md"));
        assert!(!is_spec_file(""));
    }

    #[test]
    fn schema_errors_are_none_for_an_array_of_fixes() {
        let none: Vec<String> = Vec::new();
        assert_eq!(schema_errors(&serde_json::json!([])), none);
        let fixes = serde_json::json!([
            {"specFile": "specs/a.md", "specNumber": "1.2.1", "suggestedFix": "- 1.2.1 one"},
            {"specFile": "specs/b/c.md", "specNumber": "2", "suggestedFix": ""}
        ]);
        assert_eq!(schema_errors(&fixes), none);
    }

    #[test]
    fn schema_errors_say_what_does_not_match() {
        let errors = |output: Value| schema_errors(&output);
        assert_eq!(errors(serde_json::json!({})), ["output must be of type array"]);
        assert_eq!(errors(serde_json::json!(["specs/a.md"])), ["output[0] must be of type object"]);
        assert_eq!(
            errors(serde_json::json!([{}])),
            ["output[0] is missing specFile", "output[0] is missing specNumber", "output[0] is missing suggestedFix"]
        );
        assert_eq!(
            errors(serde_json::json!([{"specFile": 1, "specNumber": 1, "suggestedFix": 1}])),
            [
                "output[0].specFile must be of type string",
                "output[0].specNumber must be of type string",
                "output[0].suggestedFix must be of type string"
            ]
        );
        let valid = serde_json::json!({"specFile": "specs/a.md", "specNumber": "1", "suggestedFix": "y"});
        let invalid = serde_json::json!({"specFile": "README.md", "specNumber": "one", "suggestedFix": "", "why": ""});
        assert_eq!(
            errors(serde_json::json!([valid, invalid])),
            [
                r"output[1].specFile must match ^specs/.+\.md$",
                r"output[1].specNumber must match ^[0-9]+(\.[0-9]+)*$",
                "output[1] must not have the property why"
            ]
        );
    }

    #[test]
    fn number_of_reads_the_number_a_spec_line_starts_with() {
        assert_eq!(number_of("- 1.2 one thing"), Some("1.2"));
        assert_eq!(number_of("  - 1.2.1 nested"), Some("1.2.1"));
        assert_eq!(number_of("* 3 starred"), Some("3"));
        assert_eq!(number_of("## 1. usage"), Some("1"));
        assert_eq!(number_of("4.1 bare"), Some("4.1"));
        assert_eq!(number_of("# specs"), Some("specs"));
        assert_eq!(number_of(""), None);
        assert_eq!(number_of("  - "), None);
    }

    #[test]
    fn offending_is_the_line_of_the_item() {
        let content = "# a\n\n## 1. requirements\n- 1.1 one thing\n- 1.10 ten\n";
        assert_eq!(simple("").offending(content), Some("- 1.1 one thing"));
        assert_eq!(fix_of("a.md", "1", "").offending(content), Some("## 1. requirements"));
        assert_eq!(fix_of("a.md", "1.10", "").offending(content), Some("- 1.10 ten"));
        assert_eq!(fix_of("a.md", "1.2", "").offending(content), None);
        assert_eq!(simple("").offending(""), None);
    }

    #[test]
    fn show_marks_a_replacement_with_both_lines() {
        assert_eq!(
            simple("- 1.1 one").show(Some("- 1.1 one thing")),
            "  # specs/a.md 1.1 will be replaced\n  ~ - 1.1 one thing\n    -> - 1.1 one\n"
        );
    }

    #[test]
    fn show_marks_a_deletion_with_the_deleted_line() {
        assert_eq!(simple("").show(Some("- 1.1 one thing")), "  # specs/a.md 1.1 will be deleted\n  - - 1.1 one thing\n");
    }

    #[test]
    fn show_says_when_the_item_is_missing() {
        assert_eq!(fix_of("a.md", "2", "").show(None), "  # a.md 2 will be deleted\n  - (not found)\n");
    }

    #[test]
    fn show_leaves_out_the_indentation_of_a_nested_item() {
        let shown = fix_of("a.md", "1.1.1", "  - 1.1.1 b").show(Some("  - 1.1.1 a  "));
        assert_eq!(shown, "  # a.md 1.1.1 will be replaced\n  ~ - 1.1.1 a\n    -> - 1.1.1 b\n");
    }

    #[test]
    fn summary_counts_the_fixes_and_the_items_ignored() {
        assert_eq!(summary(1, 2, 120), "Lint: 1 changed, 2 rejected, 120 previously passing (ignored).\n");
    }

    #[test]
    fn only_files_inside_the_project_are_safe() {
        let safe = |file| fix_of(file, "1", "b").is_safe();
        assert!(safe("README.md"));
        assert!(safe("specs/a/a.md"));
        assert!(!safe(""));
        assert!(!safe("/etc/passwd"));
        assert!(!safe("../x"));
        assert!(!safe("specs/../../x"));
    }

    #[test]
    fn apply_replaces_the_offending_line() {
        let fix = simple("- 1.1 B");
        assert_eq!(fix.apply("# a\n- 1.1 b\n- 1.2 c\n"), Some("# a\n- 1.1 B\n- 1.2 c\n".to_string()));
        assert_eq!(fix.apply("# a\n- 1.1 b"), Some("# a\n- 1.1 B".to_string()));
        assert_eq!(fix.apply("- 1.1 b\n- 1.1 b\n"), Some("- 1.1 B\n- 1.1 b\n".to_string()));
    }

    #[test]
    fn apply_deletes_the_offending_line_when_nothing_is_suggested() {
        let fix = simple("");
        assert_eq!(fix.apply("# a\n- 1.1 b\n- 1.2 c\n"), Some("# a\n- 1.2 c\n".to_string()));
        assert_eq!(fix.apply("- 1.1 b\n"), Some(String::new()));
    }

    #[test]
    fn apply_fails_when_the_item_is_missing() {
        assert_eq!(simple("- 1.1 B").apply("# a\n- 1.2 c\n"), None);
        assert_eq!(simple("- 1.1 B").apply(""), None);
    }
}
