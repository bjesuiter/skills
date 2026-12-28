"""Find installed skills and collapse links to one entry per real directory.

Shared by the usage and duplicate audits. Read-only. Python 3.9+, stdlib only.
"""

import hashlib
import os
import re
from pathlib import Path

# Which harnesses load skills from which directory, relative to home or a repo.
GLOBAL_ROOTS = (
    (".agents/skills", ("codex", "pi", "opencode")),
    (".claude/skills", ("claude", "opencode")),
    (".codex/skills", ("codex",)),
    (".codex/skills/.system", ("codex",)),
    (".pi/agent/skills", ("pi",)),
    (".config/opencode/skills", ("opencode",)),
)
REPO_ROOTS = (
    (".agents/skills", ("codex", "pi", "opencode")),
    (".claude/skills", ("claude", "opencode")),
    (".codex/skills", ("codex",)),
    (".pi/skills", ("pi",)),
    (".opencode/skills", ("opencode",)),
)
IGNORED_PARTS = {".git", ".DS_Store", "__pycache__", "node_modules"}


def add_scope_arguments(parser):
    parser.add_argument("--home", type=Path, default=Path.home(), help="home directory to inspect")
    parser.add_argument("--no-global", action="store_true", help="skip the global skill directories")
    parser.add_argument("--repo", type=Path, action="append", default=[],
                        help="also include this repository's project skills (repeatable)")
    parser.add_argument("--root", type=Path, action="append", default=[],
                        help="also include a directory of skill folders (repeatable)")


def scope_roots(args):
    roots = []
    if not args.no_global:
        roots += [(args.home / path, harnesses) for path, harnesses in GLOBAL_ROOTS]
    for repo in args.repo:
        roots += [(repo.expanduser().resolve() / path, harnesses) for path, harnesses in REPO_ROOTS]
    roots += [(root.expanduser(), ()) for root in args.root]
    return roots


def read_frontmatter(text):
    """Return (fields, body) for the top-level scalar fields of a SKILL.md."""
    match = re.match(r"\ufeff?---\s*\n(.*?)\n---[^\S\n]*(?:\n|$)", text, re.DOTALL)
    if not match:
        return {}, text
    fields = {}
    key = None
    for line in match.group(1).splitlines():
        top = re.match(r"([A-Za-z][\w-]*):\s*(.*)$", line)
        if top:
            key, value = top.group(1), top.group(2).strip()
            fields[key] = "" if re.fullmatch(r"[>|][+-]?\d*", value) else value
        elif key and line[:1].isspace():
            fields[key] = f"{fields[key]} {line.strip()}".strip()
    for name, value in fields.items():
        if len(value) > 1 and value[0] == value[-1] and value[0] in "\"'":
            fields[name] = value[1:-1]
    return fields, text[match.end():]


def tree_files(directory, parents=()):
    """Yield every file below a directory, following links but not link cycles."""
    parents += (directory.resolve(),)
    for path in sorted(directory.iterdir()):
        if path.name in IGNORED_PARTS:
            continue
        if path.is_dir():
            if path.resolve() not in parents:
                yield from tree_files(path, parents)
        else:
            yield path


def tree_hash(directory):
    """Hash every file's relative path and content, so equal hashes mean equal skills."""
    digest = hashlib.sha256()
    for path in tree_files(directory):
        content = hashlib.sha256(path.read_bytes()).hexdigest() if path.is_file() else "unreadable"
        digest.update(f"{path.relative_to(directory).as_posix()}\0{content}\n".encode())
    return digest.hexdigest()


def discover(roots):
    """Return (skills, problems). Several paths to one real directory give one skill."""
    skills = {}
    problems = []
    for root, harnesses in roots:
        if not root.is_dir():
            continue
        for entry in sorted(root.iterdir()):
            if entry.name.startswith("."):
                continue
            if entry.is_symlink() and not entry.exists():
                problems.append(f"broken link: {entry}")
                continue
            skill_file = entry / "SKILL.md"
            if not skill_file.is_file():
                continue
            real = entry.resolve()
            skill = skills.get(real)
            if skill is None:
                text = skill_file.read_text(encoding="utf-8", errors="replace")
                fields, body = read_frontmatter(text)
                skill = skills[real] = {
                    "name": fields.get("name") or entry.name,
                    "directory": str(real),
                    "description": fields.get("description", ""),
                    "manual_only": fields.get("disable-model-invocation", "").lower() == "true",
                    "body": body,
                    "text": text,
                    "tree_hash": tree_hash(real),
                    "installed_at": installed_at(real),
                    "aliases": set(),
                    "paths": [],
                    "harnesses": set(),
                }
            skill["aliases"].update((skill["name"], entry.name, real.name))
            if str(entry) not in skill["paths"]:
                skill["paths"].append(str(entry))
            skill["harnesses"].update(harnesses)
    return sorted(skills.values(), key=lambda skill: (skill["name"], skill["directory"])), problems


def installed_at(directory):
    """Creation time of this copy. A reinstall resets it, so it is only a lower bound."""
    stat = os.stat(directory)
    return getattr(stat, "st_birthtime", stat.st_mtime)


def short(path, home):
    path = str(path)
    home = str(home)
    return "~" + path[len(home):] if path.startswith(home + os.sep) else path
