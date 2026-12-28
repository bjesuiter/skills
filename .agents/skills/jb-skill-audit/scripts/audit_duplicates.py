#!/usr/bin/env python3
"""List copied and overlapping skills. Links to one directory count as one skill.

Read-only. Similarity is word overlap (Jaccard): a hint for which pairs to read,
not a verdict.
"""

import argparse
import json
import re
import sys
from itertools import combinations
from pathlib import Path

from skill_inventory import add_scope_arguments, discover, scope_roots, short

STOP_WORDS = set(
    "a an and any are as ask asks at be by can do does for from has have how if in into is it its "
    "jb not of on only or other skill so such that the their them then this to use used user uses "
    "using want wants what when whenever where which with without you your".split()
)


def positive(value):
    number = float(value)
    if not number > 0:
        raise argparse.ArgumentTypeError("must be greater than 0")
    return number


def words(text):
    return set(re.findall(r"[a-z0-9]{2,}", text.lower())) - STOP_WORDS


def jaccard(left, right):
    return len(left & right) / len(left | right) if left and right else 0.0


def same_name_groups(skills):
    groups = {}
    for skill in skills:
        groups.setdefault(skill["name"], []).append(skill)
    result = []
    for name, copies in groups.items():
        if len(copies) < 2:
            continue
        if len({copy["tree_hash"] for copy in copies}) == 1:
            state = "identical"
        elif len({copy["text"] for copy in copies}) == 1:
            state = "same SKILL.md, other files differ"
        else:
            state = "different content"
        harnesses = [harness for copy in copies for harness in copy["harnesses"]]
        result.append({
            "name": name,
            "state": state,
            "collides_in": sorted({h for h in harnesses if harnesses.count(h) > 1}),
            "copies": [copy["directory"] for copy in copies],
        })
    return sorted(result, key=lambda group: (not group["collides_in"], group["state"], group["name"]))


def similar_pairs(skills, min_description, min_body):
    unique = {}
    for skill in skills:
        unique.setdefault(skill["name"], skill)
    indexed = [(skill, words(skill["description"]), words(skill["body"])) for skill in unique.values()]
    pairs = []
    for (left, left_desc, left_body), (right, right_desc, right_body) in combinations(indexed, 2):
        description = jaccard(left_desc, right_desc)
        body = jaccard(left_body, right_body)
        if description >= min_description or body >= min_body:
            pairs.append({
                "names": [left["name"], right["name"]],
                "description": round(description, 2),
                "body": round(body, 2),
                "directories": [left["directory"], right["directory"]],
            })
    return sorted(pairs, key=lambda pair: -max(pair["description"] / min_description, pair["body"] / min_body))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--min-description", type=positive, default=0.25, help="description overlap to report")
    parser.add_argument("--min-body", type=positive, default=0.3, help="body overlap to report")
    parser.add_argument("--json", type=Path, help="also write the full result to this file")
    add_scope_arguments(parser)
    args = parser.parse_args()

    skills, problems = discover(scope_roots(args))
    if not skills:
        sys.exit("error: no installed skills found in this scope")
    groups = same_name_groups(skills)
    pairs = similar_pairs(skills, args.min_description, args.min_body)
    links = sum(len(skill["paths"]) - 1 for skill in skills)

    print(f"{len(skills)} skill directories, {len({s['name'] for s in skills})} names, "
          f"{links} extra links ignored")
    for problem in problems:
        print(problem)
    print(f"\n## same name, separate copies ({len(groups)})")
    batches = {}
    for group in groups:
        roots = tuple(short(Path(directory).parent, args.home) for directory in group["copies"])
        batches.setdefault((group["state"], tuple(group["collides_in"]), roots), []).append(group["name"])
    for (state, collides_in, roots), names in batches.items():
        where = f"copies compete in {', '.join(collides_in)}" if collides_in else "one copy per harness"
        print(f"{state}; {where}: {', '.join(names)}")
        for root in roots:
            print(f"  {root}")
    print(f"\n## similar, different names ({len(pairs)})")
    for pair in pairs:
        print(f"{' <> '.join(pair['names'])}: description {pair['description']}, body {pair['body']}")
    if args.json:
        args.json.write_text(json.dumps({
            "problems": problems, "same_name": groups, "similar": pairs}, indent=2) + "\n")


if __name__ == "__main__":
    main()
