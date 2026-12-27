#!/usr/bin/env python3
"""Count in how many local sessions each installed skill was used.

Streams every Codex, Claude Code, and Pi session in the window, including
subagent sessions and Codex rollouts compressed to .jsonl.zst. Prints counts
and dates only, never conversation text. Read-only; nothing is uploaded.

Evidence levels per session:
  loaded   the skill was invoked, injected, or its installed SKILL.md was read
  touched  only its files were referenced: edited, compared, listed in bulk,
           or read from a source checkout
"""

import argparse
import json
import re
import shutil
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

from skill_inventory import add_scope_arguments, discover, scope_roots

# A single call naming more skills than this is an inventory, not a use.
BULK_LIMIT = 6
NEEDLES = (b"skills/", b"SKILL.md", b'"Skill"', b"<skill", b"Base directory for this skill")
SKILL_FILE = re.compile(r"([^\s\"'`=:(\\]*?)([^/\s\"'`\\]+)/SKILL\.md")
SKILL_DIR = re.compile(r"skills/(?:\.system/)?([^/\s\"'`\\]+)/")
INSTALLED_ROOT = re.compile(r"(?:^|/)\.(?:agents|claude|codex|pi|pi/agent|config/opencode|opencode)/skills/(?:\.system/)?$")
INJECTED = (
    re.compile(r"\s*<skill>\s*<name>([^<]+)</name>"),  # Codex
    re.compile(r"\s*<skill name=\"([^\"]+)\""),  # Pi
    re.compile(r"\s*Base directory for this skill: \S*?([^/\s]+)/?(?:\s|$)"),  # Claude Code
)
LOOP_VALUES = re.compile(r"\bfor \w+ in ([^;]+?)(?:;| do\b)")
QUOTED = re.compile(r"[\"'`]([\w.-]+)[\"'`]")
EDIT_TOOLS = {"edit", "multiedit", "write", "apply_patch"}


def parse_time(value):
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def base_name(name):
    return name.strip().split(":")[-1]


def evidence_from_user_text(text):
    for pattern in INJECTED:
        match = pattern.match(text)
        if match:
            return {base_name(match.group(1)): "loaded"}
    return {}


def expand_name(name, text, known):
    """Resolve {a,b} and loop variables in a skill path to the names they stand for."""
    if name.startswith("{") and name.endswith("}"):
        return {part.strip() for part in name[1:-1].split(",")}
    if "$" not in name:
        return {name}
    values = {word for clause in LOOP_VALUES.findall(text) for word in clause.split()}
    return (values | set(QUOTED.findall(text))) & known


def evidence_from_call(tool, arguments, known=frozenset()):
    """Classify the skills one tool call refers to."""
    if tool == "Skill" and isinstance(arguments, dict) and arguments.get("skill"):
        return {base_name(str(arguments["skill"])): "loaded"}
    if isinstance(arguments, (dict, list)):
        text = json.dumps(arguments, ensure_ascii=False)
    else:
        text = str(arguments or "")
    text = text.replace("\\n", " ").replace("\\", "")
    installed, elsewhere = set(), set()
    for prefix, name in SKILL_FILE.findall(text):
        names = expand_name(name, text, known)
        (installed if INSTALLED_ROOT.search(prefix) else elsewhere).update(names)
    directories = {part for name in SKILL_DIR.findall(text) for part in expand_name(name, text, known)}
    mentioned = installed | elsewhere | (directories & known)
    editing = tool.lower() in EDIT_TOOLS or "*** Begin Patch" in text
    if editing or len(mentioned) > BULK_LIMIT:
        return {name: "touched" for name in mentioned}
    # The same skill read in two places at once is a comparison of copies.
    return {name: "loaded" if name in installed - elsewhere else "touched" for name in mentioned}


def content_blocks(content):
    if isinstance(content, str):
        return [{"type": "text", "text": content}]
    return [block for block in content or [] if isinstance(block, dict)]


def record_evidence(source, record, known=frozenset()):
    """Return {skill name: level} for one session record."""
    found = {}

    def merge(evidence):
        for name, level in evidence.items():
            if found.get(name) != "loaded":
                found[name] = level

    if source == "codex":
        payload = record.get("payload")
        if record.get("type") != "response_item" or not isinstance(payload, dict):
            return found
        kind = payload.get("type")
        if kind in ("function_call", "custom_tool_call", "local_shell_call"):
            arguments = payload.get("arguments") or payload.get("input") or payload.get("action")
            merge(evidence_from_call(payload.get("name") or kind, arguments, known))
        elif kind == "message" and payload.get("role") == "user":
            for block in content_blocks(payload.get("content")):
                merge(evidence_from_user_text(block.get("text") or ""))
        return found

    message = record.get("message")
    if record.get("type") not in ("user", "assistant", "message") or not isinstance(message, dict):
        return found
    for block in content_blocks(message.get("content")):
        kind = block.get("type")
        if kind == "text" and message.get("role") == "user":
            merge(evidence_from_user_text(block.get("text") or ""))
        elif kind == "tool_use":
            merge(evidence_from_call(str(block.get("name")), block.get("input"), known))
        elif kind == "toolCall":
            merge(evidence_from_call(str(block.get("name")), block.get("arguments"), known))
    return found


@contextmanager
def open_lines(path):
    """Yield the file's lines as bytes, decompressing .zst as a stream."""
    if path.suffix != ".zst":
        with path.open("rb") as stream:
            yield stream
        return
    process = subprocess.Popen(["zstd", "-dcq", str(path)], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    finished = False
    try:
        yield process.stdout
        finished = True
    finally:
        process.stdout.close()
        code = process.wait()
    if finished and code:
        raise OSError(f"zstd failed for {path}")


def scan_file(source, path, cutoff, known=frozenset()):
    """Return ({skill: (level, last time)}, undecodable line count) for one session."""
    session = {}
    bad_lines = 0
    with open_lines(path) as lines:
        for line in lines:
            if not any(needle in line for needle in NEEDLES):
                continue
            try:
                record = json.loads(line)
            except ValueError:
                bad_lines += 1
                continue
            if not isinstance(record, dict):
                continue
            when = parse_time(record.get("timestamp"))
            if when is None or when < cutoff:
                continue
            for name, level in record_evidence(source, record, known).items():
                old_level, old_when = session.get(name, ("touched", when))
                if old_level == "loaded" and level == "touched":
                    continue
                session[name] = (level, max(when, old_when) if level == old_level else when)
    return session, bad_lines


def session_files(source, home):
    if source == "codex":
        roots = [home / ".codex/sessions", home / ".codex/archived_sessions"]
        patterns = ("rollout-*.jsonl", "rollout-*.jsonl.zst")
    else:
        roots = [home / (".claude/projects" if source == "claude" else ".pi/agent/sessions")]
        patterns = ("*.jsonl",)
    return [path for root in roots if root.is_dir()
            for pattern in patterns for path in root.rglob(pattern)]


def scan_or_none(job):
    try:
        return scan_file(*job)
    except OSError:
        return None


def scan(home, cutoff, have_zstd, known=frozenset(), workers=4):
    usage = {}
    sources = {}
    for source in ("codex", "claude", "pi"):
        files = session_files(source, home)
        info = sources[source] = {
            "files_found": len(files), "files_scanned": 0, "files_failed": 0,
            "files_skipped_no_zstd": 0, "undecodable_lines": 0, "oldest_file": None,
        }
        times = [(path, datetime.fromtimestamp(path.stat().st_mtime, timezone.utc)) for path in files]
        if times:
            info["oldest_file"] = min(when for _, when in times).date().isoformat()
        jobs = []
        for path, modified in times:
            if modified < cutoff:
                continue
            if path.suffix == ".zst" and not have_zstd:
                info["files_skipped_no_zstd"] += 1
                continue
            jobs.append((source, path, cutoff, known))
        with ThreadPoolExecutor(1) if workers < 2 else ProcessPoolExecutor(workers) as pool:
            results = list(pool.map(scan_or_none, jobs, chunksize=8))
        for result in results:
            if result is None:
                info["files_failed"] += 1
                continue
            session, bad_lines = result
            info["files_scanned"] += 1
            info["undecodable_lines"] += bad_lines
            for name, (level, when) in session.items():
                entry = usage.setdefault(name, {
                    "loaded": 0, "touched": 0, "last_loaded": None, "by_source": {}})
                entry[level] += 1
                if level == "loaded":
                    entry["by_source"][source] = entry["by_source"].get(source, 0) + 1
                    entry["last_loaded"] = max(entry["last_loaded"] or when, when)
    return usage, sources


def unread_sources(home):
    """Histories of other harnesses that exist here but that this scan cannot read."""
    candidates = {
        "opencode": (".local/share/opencode/opencode.db", ".local/share/opencode/storage"),
        "openclaw": (".openclaw/agents",),
        "warp": ("Library/Group Containers/2BBY89MBSN.dev.warp", ".local/share/warp-terminal"),
        "grok": (".grok/sessions",),
        "zcode": (".zcode/cli/rollout",),
        "hermes": (".hermes/state.db",),
    }
    return [name for name, paths in candidates.items() if any((home / path).exists() for path in paths)]


def dependents(name, skills):
    """Other skills whose SKILL.md names this one. Plain words need `name`, /name, or $name."""
    prefix = r"(?<![\w-])" if "-" in name else r"[`/$]"
    pattern = re.compile(prefix + re.escape(name) + r"(?![\w-])")
    return sorted({skill["name"] for skill in skills
                   if skill["name"] != name and pattern.search(skill["text"])})


def summarize(skills, usage, cutoff):
    """One row per skill name: copies of a skill share their usage."""
    rows = {}
    for skill in skills:
        row = rows.setdefault(skill["name"], {"name": skill["name"], "aliases": set(), "paths": [],
                                              "installed_at": 0, "manual_only": skill["manual_only"]})
        row["aliases"] |= skill["aliases"]
        row["paths"] += skill["paths"]
        row["installed_at"] = max(row["installed_at"], skill["installed_at"])
    result = []
    for row in rows.values():
        found = [usage[alias] for alias in row["aliases"] if alias in usage]
        by_source = {}
        for item in found:
            for source, count in item["by_source"].items():
                by_source[source] = by_source.get(source, 0) + count
        last = max((item["last_loaded"] for item in found if item["last_loaded"]), default=None)
        loaded = sum(item["loaded"] for item in found)
        touched = sum(item["touched"] for item in found)
        installed = datetime.fromtimestamp(row["installed_at"], timezone.utc)
        result.append({
            "name": row["name"],
            "status": "used" if loaded else "touched-only" if touched else "no-evidence",
            "loaded_sessions": loaded,
            "touched_sessions": touched,
            "last_loaded": last.date().isoformat() if last else None,
            "by_source": by_source,
            "copy_created": installed.date().isoformat(),
            "copy_newer_than_window": installed > cutoff,
            "manual_only": row["manual_only"],
            "named_by": dependents(row["name"], skills),
            "paths": row["paths"],
        })
    return sorted(result, key=lambda row: (row["loaded_sessions"], row["touched_sessions"], row["name"]))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--days", type=int, default=90, help="lookback window (default 90)")
    parser.add_argument("--json", type=Path, help="also write the full result to this file")
    add_scope_arguments(parser)
    args = parser.parse_args()

    cutoff = datetime.now(timezone.utc) - timedelta(days=args.days)
    skills, problems = discover(scope_roots(args))
    if not skills:
        sys.exit("error: no installed skills found in this scope")
    known = frozenset(alias for skill in skills for alias in skill["aliases"])
    usage, sources = scan(args.home, cutoff, shutil.which("zstd") is not None, known)
    rows = summarize(skills, usage, cutoff)
    unread = unread_sources(args.home)

    print(f"window: {args.days} days, since {cutoff.date()}")
    for source, info in sources.items():
        if not info["files_found"]:
            print(f"source {source}: no history found")
            continue
        late = info["oldest_file"] > cutoff.date().isoformat()
        print(f"source {source}: {info['files_scanned']} sessions scanned, oldest file {info['oldest_file']}"
              + (" (HISTORY STARTS INSIDE WINDOW)" if late else ""))
        for key in ("files_failed", "files_skipped_no_zstd", "undecodable_lines"):
            if info[key]:
                print(f"  MISSING {key}: {info[key]}")
    if unread:
        print(f"MISSING present but not read: {', '.join(unread)}")
    for problem in problems:
        print(problem)
    for status in ("no-evidence", "touched-only", "used"):
        group = [row for row in rows if row["status"] == status]
        print(f"\n## {status} ({len(group)})")
        for row in group:
            sources_text = " ".join(f"{key}={value}" for key, value in sorted(row["by_source"].items()))
            print(f"{row['name']}: loaded {row['loaded_sessions']}, touched {row['touched_sessions']}"
                  f", last {row['last_loaded'] or '-'}, copy from {row['copy_created']}"
                  + (f", {sources_text}" if sources_text else "")
                  + (", manual-only" if row["manual_only"] else "")
                  + (f", named by {' '.join(row['named_by'])}" if row["named_by"] else ""))
    if args.json:
        args.json.write_text(json.dumps({
            "window_days": args.days, "since": cutoff.isoformat(), "sources": sources,
            "unread_sources": unread, "problems": problems, "skills": rows,
        }, indent=2) + "\n")


if __name__ == "__main__":
    main()
