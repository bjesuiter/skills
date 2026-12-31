"""Run the real autoreview script against temporary git repos and a fake Claude executable."""

import json
import os
import subprocess
import sys
import tempfile
import unicodedata
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().with_name("autoreview")
UMLAUT = unicodedata.normalize("NFC", "größe.js")
FAKE_CLAUDE = f"""#!{sys.executable}
import os, pathlib, sys
pathlib.Path(os.environ["FAKE_PROMPT"]).write_bytes(sys.stdin.buffer.read())
print(os.environ["FAKE_REPORT"])
"""


class ReviewPathTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="autoreview-test.")
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        self.repo = root / "repo"
        self.repo.mkdir()
        self.prompt_file = root / "prompt.txt"
        engine = root / "claude"
        engine.write_text(FAKE_CLAUDE, encoding="utf-8")
        engine.chmod(0o755)
        self.env = {key: value for key, value in os.environ.items() if not key.startswith("GIT_")}
        self.env.update(
            GIT_CONFIG_GLOBAL="/dev/null",
            GIT_CONFIG_NOSYSTEM="1",
            CLAUDE_BIN=str(engine),
            FAKE_PROMPT=str(self.prompt_file),
            PYTHONUTF8="1",
        )
        self.git("init", "-q", "-b", "main")
        self.git("config", "user.name", "Test")
        self.git("config", "user.email", "test@example.invalid")
        self.write("base.js", "base\n")
        self.commit()

    def git(self, *args, stdin=None):
        subprocess.run(["git", *args], cwd=self.repo, env=self.env, input=stdin, check=True, capture_output=True)

    def write(self, name, text):
        (self.repo / name).write_text(text, encoding="utf-8")

    def commit(self):
        self.git("add", "-A")
        self.git("commit", "-q", "-m", "change")

    def review(self, reported_path, *args):
        """Review with an engine that reports one finding at reported_path."""
        report = {
            "findings": [
                {
                    "title": "Planted defect",
                    "body": "Body",
                    "priority": "P1",
                    "confidence": 0.9,
                    "category": "bug",
                    "code_location": {"file_path": reported_path, "line": 1},
                }
            ],
            "overall_correctness": "patch is incorrect",
            "overall_explanation": "Planted.",
            "overall_confidence": 0.9,
        }
        result = subprocess.run(
            [sys.executable, str(SCRIPT), "--engine", "claude", *args],
            cwd=self.repo,
            env={**self.env, "FAKE_REPORT": json.dumps(report)},
            capture_output=True,
            encoding="utf-8",
            timeout=60,
        )
        self.prompt = self.prompt_file.read_text(encoding="utf-8") if self.prompt_file.exists() else ""
        return result

    def assert_kept(self, result, path):
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn(f"[P1] Planted defect\n{path}:1\n", result.stdout)
        self.assertIn("overall: patch is incorrect", result.stdout)

    def test_local_keeps_umlaut_finding_and_shows_real_name(self):
        self.write(UMLAUT, "old\n")
        self.commit()
        self.write(UMLAUT, "new\n")
        self.assert_kept(self.review(UMLAUT, "--mode", "local"), UMLAUT)
        self.assertIn(f"+++ b/{UMLAUT}", self.prompt)

    def test_branch_keeps_umlaut_finding(self):
        self.git("checkout", "-q", "-b", "feature")
        self.write(UMLAUT, "new\n")
        self.commit()
        self.assert_kept(self.review(UMLAUT, "--mode", "branch", "--base", "main"), UMLAUT)

    def test_commit_keeps_umlaut_finding(self):
        self.write("a.js", "new\n")
        self.write(UMLAUT, "new\n")
        self.commit()
        self.assert_kept(self.review(UMLAUT, "--mode", "commit", "--commit", "HEAD"), UMLAUT)

    def test_external_diff_tool_does_not_replace_the_patch(self):
        self.git("config", "diff.external", "echo external-tool")
        self.git("checkout", "-q", "-b", "feature")
        self.write("staged.js", "staged\n")
        self.git("add", "staged.js")
        self.write("base.js", "unstaged\n")
        self.review("base.js", "--mode", "local")
        local = self.prompt
        self.commit()
        self.review("base.js", "--mode", "branch", "--base", "main")
        for mode, prompt in (("local", local), ("branch", self.prompt)):
            with self.subTest(mode=mode):
                self.assertIn("\n+staged", prompt)
                self.assertIn("\n-base\n+unstaged", prompt)
                self.assertNotIn("external-tool", prompt)

    def test_annotated_tag_message_does_not_corrupt_first_path(self):
        self.write("a.js", "new\n")
        self.commit()
        self.git("tag", "-a", "v1", "-m", "release")
        self.assert_kept(self.review("a.js", "--mode", "commit", "--commit", "v1"), "a.js")

    def test_merge_commit_lists_every_conflict_resolution(self):
        for branch in ("left", "right"):
            self.git("checkout", "-q", "-b", branch, "main")
            self.write("a.js", f"{branch}\n")
            self.write(UMLAUT, f"{branch}\n")
            self.commit()
        self.git("merge", "-q", "-s", "ours", "--no-commit", "left")
        self.write("a.js", "resolved\n")
        self.write(UMLAUT, "resolved\n")
        self.commit()
        for path in ("a.js", UMLAUT):
            with self.subTest(path=path):
                self.assert_kept(self.review(path, "--mode", "commit", "--commit", "HEAD"), path)

    def test_untracked_umlaut_content_reaches_engine(self):
        self.write(UMLAUT, "untracked-marker\n")
        self.review(UMLAUT, "--mode", "local")
        self.assertEqual(self.prompt.split("# Untracked Files")[-1].strip(), f"## {UMLAUT}\nuntracked-marker")

    def test_special_names_match_in_raw_trimmed_and_git_quoted_spelling(self):
        for name, spelling in (
            (" lead and trail ", " lead and trail "),
            (" lead and trail ", "lead and trail"),
            ("new\nline.js", "new\nline.js"),
            ('tab\t"quote".js', '"tab\\t\\"quote\\".js"'),
        ):
            with self.subTest(name=name, spelling=spelling):
                self.write(name, "special-marker\n")
                self.assert_kept(self.review(spelling, "--mode", "local"), name)
                self.assertIn("special-marker", self.prompt)
                (self.repo / name).unlink()

    def test_other_unicode_normalization_maps_to_repo_spelling(self):
        self.write(UMLAUT, "new\n")
        self.commit()
        decomposed = unicodedata.normalize("NFD", UMLAUT)
        self.assert_kept(self.review(decomposed, "--mode", "commit", "--commit", "HEAD"), UMLAUT)

    def test_non_utf8_name_is_reviewed_and_its_finding_kept(self):
        # Goes through the index because macOS file systems reject such names.
        self.write("base.js", "new\n")
        self.git("add", "base.js")
        blob = subprocess.check_output(["git", "rev-parse", ":base.js"], cwd=self.repo, env=self.env).strip()
        self.git("update-index", "--index-info", stdin=b"100644 " + blob + b"\tgr\xf6sse.js\n")
        self.git("commit", "-q", "-m", "latin-1 name")
        shown = "gr\ufffdsse.js"
        for path in ("base.js", shown):
            with self.subTest(path=path):
                self.assert_kept(self.review(path, "--mode", "commit", "--commit", "HEAD"), path)
        self.assertIn(f"+++ b/{shown}", self.prompt)

    def test_dot_slash_prefix_is_reported_as_repo_path(self):
        self.write("plain.js", "new\n")
        self.assert_kept(self.review("./plain.js", "--mode", "local"), "plain.js")

    def test_out_of_scope_finding_is_still_ignored(self):
        self.write("plain.js", "new\n")
        result = self.review("base.js", "--mode", "local")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("ignored out-of-scope finding 0: Planted defect (base.js:1)", result.stderr)
        self.assertIn("overall: patch is correct", result.stdout)

    def test_paths_outside_repo_are_still_rejected(self):
        self.write("plain.js", "new\n")
        for path in ("/plain.js", "./../plain.js"):
            with self.subTest(path=path):
                result = self.review(path, "--mode", "local")
                self.assertEqual(result.returncode, 1)
                self.assertIn(f"finding 0 uses invalid file path: {path}", result.stderr)


if __name__ == "__main__":
    unittest.main()
