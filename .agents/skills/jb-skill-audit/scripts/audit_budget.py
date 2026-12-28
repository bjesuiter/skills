#!/usr/bin/env python3
"""Show how much context the skill list costs and how much of it survives.

Codex: asks the installed CLI for the list it sends, as configured and with
descriptions switched the other way. Claude Code: reads the list saved in the newest
session. Pi and opencode: estimated from the installed files. Read-only; prints
skill names, sizes, and dates only.
"""

import argparse
import json
import math
import os
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

from skill_inventory import add_scope_arguments, discover, scope_roots

CODEX_FEATURE = "omit_skill_descriptions"
CODEX_LINE = re.compile(r"- (\S+):(?: (.*?))? ?\(file: [^()]*\)$")
ESTIMATED = ("pi", "opencode")


def tokens(text):
    """Approximate tokens the way Codex budgets them: four UTF-8 bytes each."""
    return math.ceil(len(text.encode()) / 4)


def flat(text):
    return " ".join(text.split())


def strings(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, (list, dict)):
        for item in value.values() if isinstance(value, dict) else value:
            yield from strings(item)


def parse_codex(prompt):
    """Return (listing text, {name: shown description}) from `codex debug prompt-input`."""
    for text in strings(prompt):
        if "<skills_instructions>" in text:
            matches = filter(None, map(CODEX_LINE.match, text.splitlines()))
            return text, {match[1]: match[2] or "" for match in matches}
    return None


def parse_claude(attachment):
    """Return (listing text, {name: shown description}) from a skill_listing attachment."""
    text = attachment.get("content", "")
    starts = []
    position = 0
    for name in attachment.get("names", []):
        match = re.compile(rf"^- {re.escape(name)}(?=:|$)", re.MULTILINE).search(text, position)
        if match:
            starts.append((name, match.start(), match.end()))
            position = match.end()
    shown = {}
    for index, (name, _, end) in enumerate(starts):
        stop = starts[index + 1][1] if index + 1 < len(starts) else len(text)
        shown[name] = flat(text[end:stop].removeprefix(":"))
    return text, shown


def codex_listing(cwd, *flags):
    command = ["codex", "debug", "prompt-input", *flags, "hi"]
    try:
        result = subprocess.run(command, cwd=cwd, capture_output=True, text=True, timeout=60)
        listing = parse_codex(json.loads(result.stdout))
    except FileNotFoundError:
        return None, "codex is not installed"
    except (subprocess.TimeoutExpired, json.JSONDecodeError):
        return None, "`codex debug prompt-input` failed"
    return listing, None if listing else "no skill list in the prompt"


def newest_claude_listing(home):
    """Return (date, version, attachment) of the most recently saved full list."""
    newest = None
    paths = sorted((home / ".claude/projects").glob("*/*.jsonl"), key=os.path.getmtime, reverse=True)
    for path in paths:
        # A resumed session has a new file date but an old list, so compare the lists' own times.
        # A file last changed before the best list cannot hold a newer one.
        modified = datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")
        if newest and modified < newest[0][:19]:
            break
        with path.open(encoding="utf-8", errors="replace") as lines:
            for line in lines:
                if '"skill_listing"' not in line:
                    continue
                try:
                    record = json.loads(line)
                except json.JSONDecodeError:
                    continue
                attachment = record.get("attachment")
                if (isinstance(attachment, dict) and attachment.get("type") == "skill_listing"
                        and attachment.get("isInitial")):
                    found = (record.get("timestamp", ""), record.get("version", "?"), attachment)
                    if newest is None or found[0] > newest[0]:
                        newest = found
    return (newest[0][:10], *newest[1:]) if newest else None


def state(shown, full):
    if not shown:
        return "none"
    if shown.endswith(("…", "...")) and not full.endswith(shown[-3:]):
        return "shortened"
    return "shortened" if full and len(shown) < len(full) and full.startswith(shown) else "full"


def summarize(source, text, shown, full, estimated=False):
    states = {name: state(description, full.get(name, "")) for name, description in shown.items()}
    return {"source": source, "tokens": tokens(text), "skills": len(shown), "states": states,
            "estimated": estimated}


def rank_descriptions(skills):
    """Return {name: tokens} for model-invoked skills, longest first, longest copy per name."""
    costs = {}
    for skill in skills:
        if not skill["manual_only"]:
            costs[skill["name"]] = max(costs.get(skill["name"], 0), tokens(flat(skill["description"])))
    return dict(sorted(costs.items(), key=lambda item: (-item[1], item[0])))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--top", type=int, default=25, help="how many descriptions to list")
    parser.add_argument("--json", type=Path, help="also write the full result to this file")
    add_scope_arguments(parser)
    args = parser.parse_args()

    skills, problems = discover(scope_roots(args))
    if not skills:
        sys.exit("error: no installed skills found in this scope")
    full = {}
    for skill in skills:
        full.setdefault(skill["name"], flat(skill["description"]))

    cwd = args.repo[0].expanduser() if args.repo else args.home
    listings = []
    codex_texts = set()
    with ThreadPoolExecutor() as pool:
        variants = {
            "codex, as configured": pool.submit(codex_listing, cwd),
            "codex, names only": pool.submit(codex_listing, cwd, "--enable", CODEX_FEATURE),
            "codex, with descriptions": pool.submit(codex_listing, cwd, "--disable", CODEX_FEATURE),
        }
        for source, future in variants.items():
            listing, problem = future.result()
            if listing and listing[0] not in codex_texts:
                codex_texts.add(listing[0])
                listings.append(summarize(source, *listing, full))
            elif not listing:
                problems.append(f"MISSING {source}: {problem}")
    claude = newest_claude_listing(args.home)
    if claude:
        date, version, attachment = claude
        listings.append(summarize(f"claude {version}, session of {date}", *parse_claude(attachment), full))
    else:
        problems.append("MISSING claude: no saved session has a skill list")
    for harness in ESTIMATED:
        shown = {skill["name"]: flat(skill["description"]) for skill in skills
                 if harness in skill["harnesses"] and not (harness == "pi" and skill["manual_only"])}
        if shown:
            text = "\n".join(f"- {name}: {description}" for name, description in shown.items())
            listings.append(summarize(harness, text, shown, full, estimated=True))

    for problem in problems:
        print(problem)
    print("## skill list per harness (approximate tokens)")
    for listing in listings:
        counts = [list(listing["states"].values()).count(kind) for kind in ("full", "shortened", "none")]
        note = " (estimate: all descriptions in full)" if listing["estimated"] else ""
        print(f"{listing['source']}{note}: {listing['tokens']} tokens, {listing['skills']} skills; "
              "descriptions {} full, {} shortened, {} missing".format(*counts))

    ranked = rank_descriptions(skills)
    print(f"\n## longest descriptions (all {len(ranked)} model-invoked skills: {sum(ranked.values())} tokens)")
    for name, cost in list(ranked.items())[:args.top]:
        print(f"{cost}\t{name}")
    if args.json:
        args.json.write_text(json.dumps({"problems": problems, "listings": listings, "descriptions": ranked}, indent=2) + "\n")


if __name__ == "__main__":
    main()
