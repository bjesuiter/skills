#!/usr/bin/env python3
"""Tests for the usage, duplicate, and context budget audits."""

import argparse
import json
import os
import shutil
import subprocess
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

import audit_budget
import audit_duplicates
import audit_usage
import skill_inventory

NOW = datetime.now(timezone.utc)
RECENT = (NOW - timedelta(days=1)).isoformat()
OLD = (NOW - timedelta(days=200)).isoformat()
CUTOFF = NOW - timedelta(days=90)


class HomeTestCase(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.home = Path(temporary.name).resolve()

    def skill(self, root, name, description="", body="Body", extra=None):
        directory = self.home / root / name
        directory.mkdir(parents=True)
        (directory / "SKILL.md").write_text(f"---\nname: {name}\ndescription: {description}\n---\n{body}\n")
        for file, content in (extra or {}).items():
            (directory / file).write_text(content)
        return directory

    def discover(self):
        roots = [(self.home / path, harnesses) for path, harnesses in skill_inventory.GLOBAL_ROOTS]
        return skill_inventory.discover(roots)

    def write_jsonl(self, path, records):
        path = self.home / path
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("".join(json.dumps(record) + "\n" for record in records))
        return path

    def scan(self, can_unzip=True, aliases=None):
        return audit_usage.scan(self.home, CUTOFF, can_unzip, aliases or {}, workers=1)


def codex_call(command, timestamp=RECENT):
    return {"type": "response_item", "timestamp": timestamp, "payload": {
        "type": "function_call", "name": "exec_command", "arguments": json.dumps({"cmd": command})}}


class InventoryTests(HomeTestCase):
    def test_links_to_one_directory_are_one_skill(self):
        real = self.skill(".agents/skills", "alpha")
        links = self.home / ".claude/skills"
        links.mkdir(parents=True)
        (links / "alpha").symlink_to(real)
        (links / "gone").symlink_to(self.home / "missing")
        skills, problems = self.discover()
        self.assertEqual(len(skills), 1)
        self.assertEqual(len(skills[0]["paths"]), 2)
        self.assertIn("claude", skills[0]["harnesses"])
        self.assertEqual(problems, [f"broken link: {links / 'gone'}"])
        self.assertEqual(audit_duplicates.same_name_groups(skills), [])

    def test_frontmatter_reads_block_and_quoted_descriptions(self):
        fields, body = skill_inventory.read_frontmatter(
            '---\nname: "a"\ndescription: >-\n  First line\n  second line\nmetadata:\n  internal: true\n---\nBody')
        self.assertEqual(fields["name"], "a")
        self.assertEqual(fields["description"], "First line second line")
        self.assertEqual(body, "Body")


class DuplicateTests(HomeTestCase):
    def test_copies_are_classified_and_collisions_named(self):
        self.skill(".agents/skills", "same")
        self.skill(".codex/skills", "same")
        self.skill(".claude/skills", "drift", body="Old")
        self.skill(".pi/agent/skills", "drift", body="New")
        self.skill(".claude/skills", "helper", extra={"run.sh": "1"})
        self.skill(".pi/agent/skills", "helper", extra={"run.sh": "2"})
        groups = {group["name"]: group for group in audit_duplicates.same_name_groups(self.discover()[0])}
        self.assertEqual(groups["same"]["state"], "identical")
        self.assertEqual(groups["same"]["collides_in"], ["codex"])
        self.assertEqual(groups["drift"]["state"], "different content")
        self.assertEqual(groups["drift"]["collides_in"], [])
        self.assertEqual(groups["helper"]["state"], "same SKILL.md, other files differ")

    def test_linked_helper_directories_are_compared(self):
        for root, content in ((".claude/skills", "1"), (".pi/agent/skills", "2")):
            helpers = self.home / f"helpers-{content}"
            helpers.mkdir()
            (helpers / "run.sh").write_text(content)
            (helpers / "loop").symlink_to(helpers)
            (self.skill(root, "linked") / "scripts").symlink_to(helpers)
        group, = audit_duplicates.same_name_groups(self.discover()[0])
        self.assertEqual(group["state"], "same SKILL.md, other files differ")

    def test_thresholds_must_be_positive(self):
        with self.assertRaises(argparse.ArgumentTypeError):
            audit_duplicates.positive("0")

    def test_similar_skills_are_paired_and_unrelated_ones_are_not(self):
        self.skill(".agents/skills", "one", "Review pull requests before merging", "alpha")
        self.skill(".agents/skills", "two", "Review pull requests before landing", "beta")
        self.skill(".agents/skills", "three", "Generate album artwork", "gamma")
        pairs = audit_duplicates.similar_pairs(self.discover()[0], 0.25, 0.3)
        self.assertEqual([pair["names"] for pair in pairs], [["one", "two"]])


class CallEvidenceTests(unittest.TestCase):
    def levels(self, command, known=frozenset({"tdd", "pr"})):
        return audit_usage.evidence_from_call("exec_command", json.dumps({"cmd": command}), known)

    def test_reading_the_installed_skill_is_a_load(self):
        for root in (".agents/skills", ".claude/skills", ".codex/skills/.system", ".pi/agent/skills"):
            self.assertEqual(self.levels(f'cat "/Users/x/{root}/tdd/SKILL.md"'), {"tdd": "loaded"})

    def test_braces_and_loops_are_resolved(self):
        self.assertEqual(self.levels("cat ~/.agents/skills/{tdd,pr}/SKILL.md"), {"tdd": "loaded", "pr": "loaded"})
        self.assertEqual(
            self.levels("for s in tdd pr; do cat ~/.agents/skills/$s/SKILL.md; done"),
            {"tdd": "loaded", "pr": "loaded"})

    def test_reads_survive_separators_and_line_breaks(self):
        path = "~/.agents/skills/tdd/SKILL.md"
        for command in (f"sed -n '1,5p;9p' {path}", f"cd /x\ncat {path}", f"wc -l {path} && head -50 {path}",
                        "for s in tdd\ndo\n  cat ~/.agents/skills/$s/SKILL.md\ndone"):
            self.assertEqual(self.levels(command), {"tdd": "loaded"}, command)
        for command in (f'bash -lc "cat {path}"', f"echo start; cat {path}", f'echo "start" && cat {path}',
                        f'text="$(cat {path})"'):
            self.assertEqual(self.levels(command), {"tdd": "loaded"}, command)
        script = f'const r = await tools.exec_command({{cmd:"cat {path}"}})'
        self.assertEqual(audit_usage.evidence_from_call("exec", script), {"tdd": "loaded"})
        listed = audit_usage.evidence_from_call("shell", {"command": ["bash", "-lc", f"cat {path}"]})
        self.assertEqual(listed, {"tdd": "loaded"})
        read = audit_usage.evidence_from_call("Read", {"file_path": "/x/.claude/skills/tdd/SKILL.md"})
        self.assertEqual(read, {"tdd": "loaded"})

    def test_naming_the_file_without_reading_it_is_only_touched(self):
        path = "~/.agents/skills/tdd/SKILL.md"
        for command in (f"ls -l {path}", f"echo cat {path}", f'echo "cat {path}"', f"echo 'cat {path}'",
                        f'printf "run; cat {path}"', f'rg "cat {path}" docs', f'git commit -m "cat {path}"', f"test -f {path} && cat other.md", f"git diff -- {path} | cat",
                        f"sed -i '' 's/a/b/' {path}", f"cat > {path} <<EOF"):
            self.assertEqual(self.levels(command), {"tdd": "touched"}, command)

    def test_maintenance_is_only_touched(self):
        self.assertEqual(self.levels("cat skills/jb-active/tdd/SKILL.md"), {"tdd": "touched"})
        self.assertEqual(self.levels("diff skills/tdd/SKILL.md ~/.agents/skills/tdd/SKILL.md"), {"tdd": "touched"})
        self.assertEqual(self.levels("rm -r ~/.agents/skills/tdd/scripts"), {"tdd": "touched"})
        edit = audit_usage.evidence_from_call("Edit", {"file_path": "/x/.claude/skills/tdd/SKILL.md"})
        self.assertEqual(edit, {"tdd": "touched"})
        bulk = " ".join(f"~/.agents/skills/s{number}/SKILL.md" for number in range(7))
        self.assertEqual(set(self.levels(f"cat {bulk}").values()), {"touched"})


class ScanTests(HomeTestCase):
    def test_every_harness_format_is_counted(self):
        self.write_jsonl(".codex/sessions/2026/rollout-a.jsonl", [
            {"type": "response_item", "timestamp": RECENT, "payload": {"type": "message", "role": "user", "content": [
                {"type": "input_text", "text": "<skill>\n<name>plugin:injected</name>\n<path>/x</path>"}]}},
            codex_call("cat ~/.agents/skills/read/SKILL.md"),
            codex_call("cat ~/.agents/skills/read/SKILL.md"),
        ])
        self.write_jsonl(".claude/projects/p/s/subagents/agent-a.jsonl", [
            {"type": "assistant", "timestamp": RECENT, "message": {"role": "assistant", "content": [
                {"type": "tool_use", "name": "Skill", "input": {"skill": "tool"}}]}},
            {"type": "user", "timestamp": RECENT, "message": {
                "role": "user", "content": "Base directory for this skill: /x/.claude/skills/slash\n\n# Slash"}},
        ])
        self.write_jsonl(".pi/agent/sessions/p/s/run-0/session.jsonl", [
            {"type": "message", "timestamp": RECENT, "message": {"role": "user", "content": [
                {"type": "text", "text": '<skill name="pi-skill" location="/x">'}]}},
            {"type": "message", "timestamp": RECENT, "message": {"role": "assistant", "content": [
                {"type": "toolCall", "name": "read", "arguments": {"path": "/x/.pi/agent/skills/read/SKILL.md"}}]}},
        ])
        usage, sources = self.scan()
        loaded = {name: item["loaded"] for name, item in usage.items()}
        self.assertEqual(loaded, {"injected": 1, "read": 2, "tool": 1, "slash": 1, "pi-skill": 1})
        self.assertEqual(usage["read"]["by_source"], {"codex": 1, "pi": 1})
        self.assertEqual({name: info["files_scanned"] for name, info in sources.items()},
                         {"codex": 1, "claude": 1, "pi": 1})

    def test_skill_lists_and_tool_output_are_not_use(self):
        text = "cat ~/.agents/skills/tdd/SKILL.md <skill><name>tdd</name>"
        self.write_jsonl(".codex/sessions/rollout-a.jsonl", [
            {"type": "response_item", "timestamp": RECENT, "payload": {
                "type": "function_call_output", "output": text}},
            {"type": "response_item", "timestamp": RECENT, "payload": {
                "type": "message", "role": "developer", "content": [{"type": "input_text", "text": text}]}},
        ])
        self.assertEqual(self.scan()[0], {})

    def test_window_applies_to_events_and_files(self):
        self.write_jsonl(".codex/sessions/rollout-a.jsonl", [
            codex_call("cat ~/.agents/skills/old/SKILL.md", OLD), codex_call("cat ~/.agents/skills/new/SKILL.md")])
        stale = self.write_jsonl(".codex/sessions/rollout-b.jsonl", [codex_call("cat ~/.agents/skills/b/SKILL.md")])
        long_ago = (NOW - timedelta(days=200)).timestamp()
        os.utime(stale, (long_ago, long_ago))
        usage, sources = self.scan()
        self.assertEqual(set(usage), {"new"})
        self.assertEqual((sources["codex"]["files_found"], sources["codex"]["files_scanned"]), (2, 1))

    def test_missing_coverage_is_reported(self):
        path = self.write_jsonl(".codex/sessions/rollout-a.jsonl", [codex_call("true")])
        path.write_text('{"broken skills/\n')
        path.with_name("rollout-b.jsonl.zst").write_bytes(b"not zstd")
        (self.home / ".grok/sessions").mkdir(parents=True)
        info = self.scan(can_unzip=False)[1]["codex"]
        self.assertEqual((info["undecodable_lines"], info["files_skipped_no_zstd"]), (1, 1))
        self.assertEqual(audit_usage.unread_sources(self.home), ["grok"])

    @unittest.skipUnless(shutil.which("zstd"), "zstd not installed")
    def test_compressed_rollouts_are_read_and_corrupt_ones_reported(self):
        path = self.write_jsonl(".codex/sessions/rollout-a.jsonl", [codex_call("cat ~/.agents/skills/tdd/SKILL.md")])
        subprocess.run(["zstd", "-q", "--rm", str(path)], check=True)
        path.with_name("rollout-b.jsonl.zst").write_bytes(b"not zstd")
        usage, sources = self.scan()
        self.assertEqual(usage["tdd"]["loaded"], 1)
        self.assertEqual(sources["codex"]["files_failed"], 1)

    def test_summary_separates_unused_touched_and_used(self):
        for name in ("idle", "edited", "active"):
            self.skill(".agents/skills", name)
        self.write_jsonl(".codex/sessions/rollout-a.jsonl", [
            codex_call("cat ~/.agents/skills/active/SKILL.md"), codex_call("ls skills/edited/")])
        skills = self.discover()[0]
        usage, _ = self.scan(aliases=audit_usage.alias_map(skills))
        rows = audit_usage.summarize(skills, usage, CUTOFF)
        self.assertEqual({row["name"]: row["status"] for row in rows},
                         {"idle": "no-evidence", "edited": "touched-only", "active": "used"})

    def test_a_session_counts_once_across_aliases(self):
        real = self.skill(".agents/skills", "alpha")
        links = self.home / ".claude/skills"
        links.mkdir(parents=True)
        (links / "other").symlink_to(real)
        self.write_jsonl(".codex/sessions/rollout-a.jsonl", [
            codex_call("cat ~/.agents/skills/alpha/SKILL.md"), codex_call("cat ~/.claude/skills/other/SKILL.md"),
            codex_call("ls ~/.claude/skills/other/")])
        skills = self.discover()[0]
        usage, _ = self.scan(aliases=audit_usage.alias_map(skills))
        row, = audit_usage.summarize(skills, usage, CUTOFF)
        self.assertEqual((row["loaded_sessions"], row["touched_sessions"]), (1, 0))

    def test_dependents_ignore_ordinary_words(self):
        self.skill(".agents/skills", "teach", body="Uses to-spec")
        self.skill(".agents/skills", "to-spec", body="We teach things")
        self.skill(".agents/skills", "router", body="Run /teach or `to-spec-more`")
        skills = self.discover()[0]
        self.assertEqual(audit_usage.dependents("teach", skills), ["router"])
        self.assertEqual(audit_usage.dependents("to-spec", skills), ["teach"])


class BudgetTests(HomeTestCase):
    def test_codex_list_with_and_without_descriptions(self):
        text = ("<skills_instructions>\n### Skill roots\n- `r0` = `/skills`\n### Available skills\n"
                "- alpha: Use (file: x) carefully. (file: r0/alpha/SKILL.md)\n"
                "- tools:beta: (file: r0/beta/SKILL.md)\n</skills_instructions>")
        found, shown = audit_budget.parse_codex([{"content": [{"text": "other"}, {"text": text}]}])
        self.assertEqual(found, text)
        self.assertEqual(shown, {"alpha": "Use (file: x) carefully.", "tools:beta": ""})

    def test_claude_list_keeps_multiline_descriptions_together(self):
        _, shown = audit_budget.parse_claude({
            "names": ["alpha", "tools:beta", "gamma"],
            "content": "- alpha: First\n- not a skill\n- tools:beta: Cut he…\n- gamma"})
        self.assertEqual(shown, {"alpha": "First - not a skill", "tools:beta": "Cut he…", "gamma": ""})

    def test_newest_full_claude_list_wins(self):
        def listing(day, initial, name):
            return {"type": "attachment", "timestamp": f"{day}T00:00:00Z", "version": "1", "attachment": {
                "type": "skill_listing", "isInitial": initial, "names": [name], "content": f"- {name}: x"}}
        old = self.write_jsonl(".claude/projects/p/old.jsonl", [listing("2026-01-01", True, "old")])
        resumed = NOW.timestamp() + 60
        os.utime(old, (resumed, resumed))
        self.write_jsonl(".claude/projects/p/new.jsonl",
                         [listing("2026-01-02", True, "new"), listing("2026-01-03", False, "delta")])
        date, _, attachment = audit_budget.newest_claude_listing(self.home)
        self.assertEqual((date, attachment["names"]), ("2026-01-02", ["new"]))

    def test_ranking_uses_the_longest_copy(self):
        self.skill(".claude/skills", "copied", "x" * 400)
        self.skill(".pi/agent/skills", "copied", "x" * 20)
        self.skill(".agents/skills", "middle", "x" * 200)
        self.assertEqual(list(audit_budget.rank_descriptions(self.discover()[0]).items()),
                         [("copied", 100), ("middle", 50)])

    def test_state_of_a_shown_description(self):
        full = "Use for one thing and another."
        self.assertEqual(audit_budget.state("", full), "none")
        self.assertEqual(audit_budget.state("Use for one…", full), "shortened")
        self.assertEqual(audit_budget.state("Use for one", full), "shortened")
        self.assertEqual(audit_budget.state(full, full), "full")
        self.assertEqual(audit_budget.state("Ends with...", "Ends with..."), "full")


if __name__ == "__main__":
    unittest.main()
