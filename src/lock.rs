//! The lockfile `specs.lock`: a snapshot of the spec items that pass lint, so that lint,
//! which is not deterministic, only has to look at the items that have drifted from it.

use std::path::Path;

use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use crate::lint::{is_number, number_of};

/// The lockfile, in the project directory.
pub const FILE: &str = "specs.lock";
/// The directory the specs are in, in the project directory.
const SPECS: &str = "specs";
/// What starts and ends a block of code in a spec.
const FENCE: &str = "```";

/// One spec item as the lockfile's schema describes it.
#[derive(Clone, Debug, PartialEq)]
pub struct Item {
    /// `specFile`: path of the spec file, relative to the project root.
    pub file: String,
    /// `specNumber`: number of the item within the file.
    pub number: String,
    /// `specHash`: sha256 of the item's text, in hex.
    pub hash: String,
}

/// The hash of an item's text: its lines, without the blank ones that end it.
fn hash(lines: &[&str]) -> String {
    let text = lines.join("\n");
    Sha256::digest(text.trim_end().as_bytes()).iter().map(|byte| format!("{byte:02x}")).collect()
}

/// The items in the content of the spec file `file`. An item is a line starting with a
/// number, with the lines up to the next item, such as a block of code that follows it.
pub fn items(file: &str, content: &str) -> Vec<Item> {
    let mut found: Vec<(&str, Vec<&str>)> = Vec::new();
    let mut fenced = false;
    for line in content.lines() {
        let fence = line.trim_start().starts_with(FENCE);
        let number = number_of(line).filter(|number| !fenced && !fence && is_number(number));
        fenced ^= fence;
        match (number, found.last_mut()) {
            (Some(number), _) => found.push((number, vec![line])),
            (None, Some((_, body))) => body.push(line),
            (None, None) => {}
        }
    }
    let item = |(number, body): (&str, Vec<&str>)| Item {
        file: file.to_string(),
        number: number.to_string(),
        hash: hash(&body),
    };
    found.into_iter().map(item).collect()
}

/// Collects the spec files in the directory `dir` of the project directory `root`.
fn spec_files(root: &Path, dir: &str, files: &mut Vec<String>) {
    for entry in std::fs::read_dir(root.join(dir)).into_iter().flatten().flatten() {
        let path = format!("{dir}/{}", entry.file_name().to_string_lossy());
        if entry.path().is_dir() {
            spec_files(root, &path, files);
        } else if path.ends_with(".md") {
            files.push(path);
        }
    }
}

/// The current state of the specs of the project directory `root`: every item of every
/// spec file, files in order of their path.
pub fn snapshot(root: &Path) -> Vec<Item> {
    let mut files = Vec::new();
    spec_files(root, SPECS, &mut files);
    files.sort();
    let items_of = |file: &String| {
        let content = std::fs::read_to_string(root.join(file)).unwrap_or_default();
        items(file, &content)
    };
    files.iter().flat_map(items_of).collect()
}

/// What a spec item is next to the lockfile, as `gg state show` names it.
const UNCHANGED: &str = "unchanged";
const MODIFIED: &str = "modified";
const ADDED: &str = "added";
/// The columns of the table `gg state show` shows.
const COLUMNS: [&str; 3] = ["SPEC FILE", "NUMBER", "STATE"];

/// The items the lockfile of the project directory `root` holds. A lockfile that is
/// missing or cannot be read holds none.
pub fn entries(root: &Path) -> Vec<Item> {
    let lock = std::fs::read_to_string(root.join(FILE)).unwrap_or_default();
    let lock: Value = serde_json::from_str(&lock).unwrap_or_default();
    let string = |spec: &Value, key: &str| spec[key].as_str().map(str::to_string);
    let item = |spec: &Value| {
        Some(Item { file: string(spec, "specFile")?, number: string(spec, "specNumber")?, hash: string(spec, "specHash")? })
    };
    lock["specs"].as_array().into_iter().flatten().filter_map(item).collect()
}

/// How many items of the specs of the project directory `root` the lockfile holds as they
/// are now: they passed lint before and have not changed since.
pub fn locked(root: &Path) -> usize {
    let entries = entries(root);
    snapshot(root).iter().filter(|item| entries.contains(item)).count()
}

/// The items of the specs of the project directory `root` that have drifted from the
/// lockfile: added or modified since they passed lint.
pub fn drift(root: &Path) -> Vec<Item> {
    let entries = entries(root);
    snapshot(root).into_iter().filter(|item| !entries.contains(item)).collect()
}

/// How many items of the specs of the project directory `root` have drifted from the
/// lockfile.
pub fn drifted(root: &Path) -> usize {
    drift(root).len()
}

/// Where an item goes in the lockfile: by file, then by number, part by part.
fn order(item: &Item) -> (String, Vec<u64>) {
    let parts = item.number.split('.').map(|part| part.parse().unwrap_or(u64::MAX));
    (item.file.clone(), parts.collect())
}

/// Writes the lockfile of the project directory `root`, holding `items`.
pub fn save(root: &Path, items: &[Item]) -> Result<(), String> {
    let spec = |item: &Item| json!({"specFile": item.file, "specNumber": item.number, "specHash": item.hash});
    let lock = json!({"specs": items.iter().map(spec).collect::<Vec<Value>>()});
    std::fs::write(root.join(FILE), format!("{lock:#}\n")).map_err(|e| format!("failed to write {FILE}: {e}"))
}

/// `gg state add`: adds the item `number` of the spec file `file`, as it is in the specs
/// of the project directory `root` now, to the lockfile, in place of what the lockfile
/// held for it. Fails when the specs have no such item.
pub fn add(root: &Path, file: &str, number: &str) -> Result<(), String> {
    let is = |item: &Item| item.file == file && item.number == number;
    let current: Vec<Item> = snapshot(root).into_iter().filter(is).collect();
    if current.is_empty() {
        return Err(format!("{file} {number} is not in the specs"));
    }
    let mut items: Vec<Item> = entries(root).into_iter().filter(|item| !is(item)).collect();
    items.extend(current);
    items.sort_by_key(order);
    save(root, &items)
}

/// `gg state rm`: removes the item `number` of the spec file `file` from the lockfile of
/// the project directory `root`. Fails when the lockfile does not hold it.
pub fn rm(root: &Path, file: &str, number: &str) -> Result<(), String> {
    let entries = entries(root);
    let kept: Vec<Item> = entries.iter().filter(|item| item.file != file || item.number != number).cloned().collect();
    if kept.len() == entries.len() {
        return Err(format!("{file} {number} is not in {FILE}"));
    }
    save(root, &kept)
}

/// `gg state show`: the lockfile of the project directory `root` next to its specs, as a
/// table with a row per spec item: `unchanged` when the lockfile holds the item as it is
/// now, `modified` when it holds it as it was and `added` when it does not hold it. Only
/// the added and modified items have a row, unless `all`: the unchanged ones then come
/// after them, a blank line apart. A summary counting each state ends the table.
pub fn show(root: &Path, all: bool) -> String {
    let (entries, specs) = (entries(root), snapshot(root));
    let same = |a: &Item, b: &Item| a.file == b.file && a.number == b.number;
    let state = |item: &Item| match entries.iter().filter(|entry| same(entry, item)).count() {
        0 => ADDED,
        _ if entries.contains(item) => UNCHANGED,
        _ => MODIFIED,
    };
    let mut rows: Vec<(&Item, &str)> = specs.iter().map(|item| (item, state(item))).collect();
    rows.sort_by_key(|(item, _)| order(item));
    let width = |column: usize, cell: fn(&Item) -> &str| {
        rows.iter().map(|(item, _)| cell(item).len()).fold(COLUMNS[column].len(), usize::max)
    };
    let (files, numbers) = (width(0, |item| &item.file), width(1, |item| &item.number));
    let row = |file: &str, number: &str, state: &str| format!("{file:files$}  {number:numbers$}  {state}\n");
    let count = |of: &str| rows.iter().filter(|(_, state)| *state == of).count();
    let group = |unchanged: bool| {
        let rows = rows.iter().filter(|(_, state)| (*state == UNCHANGED) == unchanged);
        rows.map(|(item, state)| row(&item.file, &item.number, state)).collect::<String>()
    };
    let unchanged = if all { group(true) } else { String::new() };
    let groups = [row(COLUMNS[0], COLUMNS[1], COLUMNS[2]) + &group(false), unchanged];
    let summary = format!("{} {MODIFIED}, {} {ADDED}, {} {UNCHANGED}\n", count(MODIFIED), count(ADDED), count(UNCHANGED));
    let table: Vec<String> = groups.into_iter().filter(|group| !group.is_empty()).chain([summary]).collect();
    table.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    fn temp_dir() -> std::path::PathBuf {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let dir = std::env::temp_dir().join(format!(
            "gg-lock-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn drifted_counts_the_added_and_modified_items() {
        let root = temp_dir();
        std::fs::create_dir_all(root.join("specs")).unwrap();
        assert_eq!(drifted(&root), 0);
        std::fs::write(root.join("specs/a.md"), "- 1 one\n- 2 two\n- 3 three\n").unwrap();
        assert_eq!(drifted(&root), 3);
        add(&root, "specs/a.md", "1").unwrap();
        add(&root, "specs/a.md", "2").unwrap();
        std::fs::write(root.join("specs/a.md"), "- 1 one\n- 2 TWO\n- 3 three\n").unwrap();
        assert_eq!(drifted(&root), 2);
    }

    fn numbers(content: &str) -> Vec<String> {
        items("specs/a.md", content).into_iter().map(|item| item.number).collect()
    }

    fn hashes(content: &str) -> Vec<String> {
        items("specs/a.md", content).into_iter().map(|item| item.hash).collect()
    }

    #[test]
    fn hash_is_the_sha256_of_the_text() {
        let abc = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
        assert_eq!(hash(&["abc"]), abc);
        assert_eq!(hash(&["abc", "", ""]), abc);
        assert_ne!(hash(&["abc", "d"]), abc);
    }

    #[test]
    fn items_are_the_numbered_lines() {
        let content = "# a\n\nabout a\n\n## 1. requirements\n- 1.1 one\n  - 1.1.1 nested\n- 1.2 two\n";
        assert_eq!(numbers(content), ["1", "1.1", "1.1.1", "1.2"]);
        assert_eq!(items("specs/a.md", content)[0].file, "specs/a.md");
        assert_eq!(numbers("# a\n\nabout a\n"), Vec::<String>::new());
    }

    #[test]
    fn an_item_holds_the_lines_up_to_the_next_item() {
        let before = hashes("- 1.1 one\n```\n2 is in a block\n```\n\n- 1.2 two\n");
        assert_eq!(before.len(), 2);
        assert_eq!(before[1], hash(&["- 1.2 two"]));
        let after = hashes("- 1.1 one\n```\n3 is in a block\n```\n- 1.2 two\n");
        assert_ne!(before[0], after[0]);
        assert_eq!(before[1], after[1]);
    }

    #[test]
    fn snapshot_reads_every_spec_file_in_order() {
        let root = temp_dir();
        assert_eq!(snapshot(&root), []);
        std::fs::create_dir_all(root.join("specs/sub")).unwrap();
        std::fs::write(root.join("specs/sub/b.md"), "- 1 b\n").unwrap();
        std::fs::write(root.join("specs/a.md"), "- 1 a\n- 2 a\n").unwrap();
        std::fs::write(root.join("specs/notes.txt"), "- 1 notes\n").unwrap();
        std::fs::write(root.join("other.md"), "- 1 other\n").unwrap();
        let found: Vec<(String, String)> =
            snapshot(&root).into_iter().map(|item| (item.file, item.number)).collect();
        let expected = [("specs/a.md", "1"), ("specs/a.md", "2"), ("specs/sub/b.md", "1")];
        assert_eq!(found, expected.map(|(file, number)| (file.to_string(), number.to_string())));
    }

    #[test]
    fn save_writes_the_lockfile() {
        let root = temp_dir();
        save(&root, &items("specs/a.md", "- 1.1 abc\n")).unwrap();
        let lock: Value = serde_json::from_str(&std::fs::read_to_string(root.join(FILE)).unwrap()).unwrap();
        let expected = json!({"specs": [
            {"specFile": "specs/a.md", "specNumber": "1.1", "specHash": hash(&["- 1.1 abc"])}
        ]});
        assert_eq!(lock, expected);
        save(&root, &[]).unwrap();
        assert_eq!(std::fs::read_to_string(root.join(FILE)).unwrap(), "{\n  \"specs\": []\n}\n");
    }

    #[test]
    fn locked_counts_the_items_the_lockfile_holds_unchanged() {
        let root = temp_dir();
        std::fs::create_dir_all(root.join("specs")).unwrap();
        std::fs::write(root.join("specs/a.md"), "- 1 a\n- 2 a\n- 3 a\n").unwrap();
        assert_eq!(locked(&root), 0, "no lockfile");
        save(&root, &snapshot(&root)).unwrap();
        assert_eq!(locked(&root), 3);
        std::fs::write(root.join("specs/a.md"), "- 1 a\n- 2 b\n- 4 a\n").unwrap();
        assert_eq!(locked(&root), 1);
        std::fs::write(root.join(FILE), "not json").unwrap();
        assert_eq!(locked(&root), 0);
        std::fs::write(root.join(FILE), "[]").unwrap();
        assert_eq!(locked(&root), 0);
    }

    #[test]
    fn save_fails_when_the_lockfile_cannot_be_written() {
        let root = temp_dir();
        std::fs::create_dir_all(root.join(FILE)).unwrap();
        assert!(save(&root, &[]).unwrap_err().starts_with("failed to write specs.lock: "));
    }

    /// A project directory whose specs hold the items of `content`.
    fn project(content: &str) -> std::path::PathBuf {
        let root = temp_dir();
        std::fs::create_dir_all(root.join("specs")).unwrap();
        std::fs::write(root.join("specs/a.md"), content).unwrap();
        root
    }

    fn held(root: &Path) -> Vec<String> {
        entries(root).into_iter().map(|item| item.number).collect()
    }

    #[test]
    fn entries_are_the_items_the_lockfile_holds() {
        let root = project("- 1 a\n");
        assert_eq!(entries(&root), []);
        save(&root, &snapshot(&root)).unwrap();
        assert_eq!(entries(&root), snapshot(&root));
        std::fs::write(root.join(FILE), r#"{"specs": [{"specFile": "specs/a.md"}, {"specFile": "specs/a.md", "specNumber": "1"}, 1]}"#).unwrap();
        assert_eq!(entries(&root), []);
    }

    #[test]
    fn add_adds_an_item_to_the_lockfile_in_order() {
        let root = project("- 1.2 a\n- 1.10 b\n- 2 c\n");
        add(&root, "specs/a.md", "1.10").unwrap();
        add(&root, "specs/a.md", "2").unwrap();
        add(&root, "specs/a.md", "1.2").unwrap();
        assert_eq!(held(&root), ["1.2", "1.10", "2"]);
        assert_eq!(locked(&root), 3);
    }

    #[test]
    fn add_replaces_what_the_lockfile_held_for_the_item() {
        let root = project("- 1 a\n- 2 b\n");
        add(&root, "specs/a.md", "1").unwrap();
        add(&root, "specs/a.md", "2").unwrap();
        std::fs::write(root.join("specs/a.md"), "- 1 A\n- 2 b\n").unwrap();
        assert_eq!(locked(&root), 1);
        add(&root, "specs/a.md", "1").unwrap();
        assert_eq!(held(&root), ["1", "2"]);
        assert_eq!(locked(&root), 2);
    }

    #[test]
    fn add_fails_for_an_item_the_specs_do_not_have() {
        let root = project("- 1 a\n");
        assert_eq!(add(&root, "specs/a.md", "2").unwrap_err(), "specs/a.md 2 is not in the specs");
        assert_eq!(add(&root, "specs/b.md", "1").unwrap_err(), "specs/b.md 1 is not in the specs");
        assert!(!root.join(FILE).exists());
    }

    #[test]
    fn rm_removes_an_item_from_the_lockfile() {
        let root = project("- 1 a\n- 2 b\n");
        save(&root, &snapshot(&root)).unwrap();
        rm(&root, "specs/a.md", "1").unwrap();
        assert_eq!(held(&root), ["2"]);
        assert_eq!(rm(&root, "specs/a.md", "1").unwrap_err(), "specs/a.md 1 is not in specs.lock");
        assert_eq!(rm(&root, "specs/b.md", "2").unwrap_err(), "specs/b.md 2 is not in specs.lock");
        assert_eq!(held(&root), ["2"]);
    }

    #[test]
    fn show_is_a_table_of_the_lockfile_next_to_the_specs() {
        let root = project("- 1 a\n- 2 b\n- 4 d\n- 5 e\n");
        assert_eq!(show(&temp_dir(), true), "SPEC FILE  NUMBER  STATE\n\n0 modified, 0 added, 0 unchanged\n");
        let all_added = "\
SPEC FILE   NUMBER  STATE
specs/a.md  1       added
specs/a.md  2       added
specs/a.md  4       added
specs/a.md  5       added

0 modified, 4 added, 0 unchanged
";
        assert_eq!(show(&root, false), all_added);
        assert_eq!(show(&root, true), all_added);
        save(&root, &snapshot(&root)).unwrap();
        std::fs::write(root.join("specs/a.md"), "- 1 a\n- 2 B\n- 3 c\n- 5 e\n").unwrap();
        let drifted = "\
SPEC FILE   NUMBER  STATE
specs/a.md  2       modified
specs/a.md  3       added
";
        let unchanged = "
specs/a.md  1       unchanged
specs/a.md  5       unchanged
";
        let summary = "
1 modified, 1 added, 2 unchanged
";
        assert_eq!(show(&root, false), format!("{drifted}{summary}"));
        assert_eq!(show(&root, true), format!("{drifted}{unchanged}{summary}"));
    }

    #[test]
    fn an_item_whose_number_is_not_one_goes_last() {
        let item = |number: &str| Item { file: "a".to_string(), number: number.to_string(), hash: String::new() };
        assert!(order(&item("9")) < order(&item("x")));
    }
}
