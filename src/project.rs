//! `gg init` and `gg scaffold`: the files a gg project and its features start from. Both only ever create
//! files; what is already there is never overwritten.

use std::path::Path;

/// The spec file `gg init` creates, relative to the project root.
pub const SPECS_FILE: &str = "specs/specs.md";

/// The content of the spec file `gg init` creates.
pub const SPECS: &str = "\
# specs

## 1. requirements
# tech stack
- 1.1 written in rust
- 1.2 uses nix flakes for local development and build
- 1.3 bdds are written in gherkin
- 1.4 100% unit test coverage
- 1.5 src follows twelve-factor app principles
- 1.6 never implements scripts
- 1.7 skills follow the agentskills.io format, including evals
- 1.8 each eval consumes under 5000 tokens
- 1.9 skills use progressive disclosure
";

/// Creates the file `file` of the project with `content`, and the directories it is in.
fn create(root: &Path, file: &str, content: &str) -> Result<(), String> {
    let path = root.join(file);
    if path.exists() {
        return Err(format!("{file} already exists"));
    }
    let dir = path.parent().unwrap_or(root);
    std::fs::create_dir_all(dir)
        .and_then(|()| std::fs::write(&path, content))
        .map_err(|e| format!("cannot create {file}: {e}"))
}

/// The directory `gg init` copies the skills into, relative to the project root.
pub const SKILLS_DIR: &str = "claude/skills";

/// The files named, each with its content in this project's skills as gg was built.
macro_rules! skill_files {
    ($($file:literal),* $(,)?) => {
        &[$(($file, include_str!(concat!("../.claude/skills/", $file)))),*]
    };
}

/// This project's generate and lint skills: each file, relative to the skills directory,
/// and its content. gg carries them, so that `gg init` needs nothing but the gg binary.
pub const SKILLS: &[(&str, &str)] = skill_files![
    "generate/SKILL.md",
    "generate/evals/evals.json",
    "lint/SKILL.md",
    "lint/evals/evals.json",
    "lint/evals/files/contradiction/specs/a.md",
    "lint/evals/files/contradiction/specs/b.md",
    "lint/evals/files/locked/specs.lock",
    "lint/evals/files/locked/specs/a.md",
    "lint/evals/files/misnumbered/specs/a.md",
    "lint/evals/files/overlap/specs/a.md",
    "lint/evals/files/pass/specs/a.md",
    "lint/schema.json",
];

/// Initialises a new gg project in `root`: creates the specs and copies the generate and
/// lint skills. Nothing is created when one of the files is already there.
pub fn init(root: &Path) -> Result<(), String> {
    let skills = SKILLS.iter().map(|(file, content)| (format!("{SKILLS_DIR}/{file}"), *content));
    let files: Vec<(String, &str)> = std::iter::once((SPECS_FILE.to_string(), SPECS)).chain(skills).collect();
    if let Some((file, _)) = files.iter().find(|(file, _)| root.join(file).exists()) {
        return Err(format!("{file} already exists"));
    }
    files.iter().try_for_each(|(file, content)| create(root, file, content))
}

/// The document `gg scaffold <arg>` creates for `arg`, relative to the project root.
pub fn scaffold_file(arg: &str) -> String {
    format!("specs/{arg}.md")
}

/// The content of the document `gg scaffold <arg>` creates for `arg`: a spec to fill in.
pub fn scaffold_content(arg: &str) -> String {
    format!(
        "# {arg}\n\nbrief summary of what {arg} does\n\n## 1. requirements\n- 1.1 <does something>\n- 1.2 <does something else>\n"
    )
}

/// Scaffolds the new feature `arg` of the project in `root`: creates the document of its
/// specs. `arg` names the document under the specs, and may put it in directories there.
pub fn scaffold(root: &Path, arg: &str) -> Result<(), String> {
    let named = |part: &str| {
        !part.is_empty() && part.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    };
    if !arg.split('/').all(named) {
        return Err(format!("{arg:?} is not a name to scaffold: use letters, digits, - and _, with / between directories"));
    }
    create(root, &scaffold_file(arg), &scaffold_content(arg))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    fn temp_dir() -> std::path::PathBuf {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let dir = std::env::temp_dir().join(format!(
            "gg-project-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn init_creates_the_specs_file() {
        let root = temp_dir();
        assert_eq!(init(&root), Ok(()));
        assert_eq!(std::fs::read_to_string(root.join(SPECS_FILE)).unwrap(), SPECS);
    }

    #[test]
    fn init_does_not_overwrite_the_specs_file() {
        let root = temp_dir();
        std::fs::create_dir_all(root.join("specs")).unwrap();
        std::fs::write(root.join(SPECS_FILE), "mine").unwrap();
        assert_eq!(init(&root), Err("specs/specs.md already exists".to_string()));
        assert_eq!(std::fs::read_to_string(root.join(SPECS_FILE)).unwrap(), "mine");
    }

    /// The files under `dir`, relative to `root`, with / between directories.
    fn files(root: &Path, dir: &Path, found: &mut Vec<String>) {
        for entry in std::fs::read_dir(dir).unwrap().flatten() {
            let path = entry.path();
            if path.is_dir() {
                files(root, &path, found);
            } else {
                found.push(path.strip_prefix(root).unwrap().to_string_lossy().replace('\\', "/"));
            }
        }
    }

    #[test]
    fn init_copies_the_generate_and_lint_skills() {
        let root = temp_dir();
        assert_eq!(init(&root), Ok(()));
        for (file, content) in SKILLS {
            assert_eq!(std::fs::read_to_string(root.join(SKILLS_DIR).join(file)).unwrap(), *content, "{file}");
        }
    }

    #[test]
    fn the_skills_gg_carries_are_all_the_files_of_the_projects_skills() {
        let skills = Path::new(env!("CARGO_MANIFEST_DIR")).join(".claude/skills");
        let mut found = Vec::new();
        files(&skills, &skills.join("generate"), &mut found);
        files(&skills, &skills.join("lint"), &mut found);
        found.sort();
        let carried: Vec<String> = SKILLS.iter().map(|(file, _)| file.to_string()).collect();
        assert_eq!(carried, found);
    }

    #[test]
    fn init_creates_nothing_when_a_skill_file_is_already_there() {
        let root = temp_dir();
        std::fs::create_dir_all(root.join("claude/skills/lint")).unwrap();
        std::fs::write(root.join("claude/skills/lint/SKILL.md"), "mine").unwrap();
        assert_eq!(init(&root), Err("claude/skills/lint/SKILL.md already exists".to_string()));
        assert_eq!(std::fs::read_to_string(root.join("claude/skills/lint/SKILL.md")).unwrap(), "mine");
        assert!(!root.join(SPECS_FILE).exists());
        assert!(!root.join("claude/skills/generate").exists());
    }

    #[test]
    fn init_fails_when_the_layout_cannot_be_created() {
        let root = temp_dir();
        std::fs::write(root.join("specs"), "a file, not a directory").unwrap();
        let why = init(&root).unwrap_err();
        assert!(why.starts_with("cannot create specs/specs.md: "), "{why}");
    }

    #[test]
    fn scaffold_creates_the_document_of_the_feature() {
        let root = temp_dir();
        assert_eq!(scaffold(&root, "my-feature"), Ok(()));
        let spec = std::fs::read_to_string(root.join("specs/my-feature.md")).unwrap();
        assert_eq!(
            spec,
            "# my-feature\n\nbrief summary of what my-feature does\n\n## 1. requirements\n- 1.1 <does something>\n- 1.2 <does something else>\n"
        );
        assert_eq!(scaffold(&root, "my-feature"), Err("specs/my-feature.md already exists".to_string()));
        assert_eq!(scaffold(&root, "gg/my_2"), Ok(()));
        assert!(root.join("specs/gg/my_2.md").is_file());
    }

    #[test]
    fn scaffold_rejects_a_name_that_is_not_a_document_under_the_specs() {
        let root = temp_dir();
        for arg in ["", "../out", "/a", "a/", "a//b", "a b", "a.md"] {
            let why = scaffold(&root, arg).unwrap_err();
            assert!(why.contains("is not a name to scaffold: "), "{why}");
        }
        assert!(!root.join("specs").exists());
    }
}
