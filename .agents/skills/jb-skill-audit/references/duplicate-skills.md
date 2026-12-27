# Duplicate Skills

Find separate copies of one skill and different skills that do the same job. Run from the `jb-skill-audit` directory:

```bash
uv run python scripts/audit_duplicates.py
```

It takes the same `--repo` and `--no-global` options as the usage scan. Links to one directory count as one skill.

## Same Name, Separate Copies

- **Copies compete in a harness:** that harness finds both, and which one wins is not obvious. Name the copy to keep.
- **One copy per harness, identical:** normal for installers that write to every harness. Leave it out of the findings, or suggest links if the copies keep drifting.
- **Different content:** one copy is stale. Diff them, find the origin, and name the current one. This matters even when each harness sees only one copy.

## Different Names, Similar Content

The overlap scores only choose which pairs to read. Read both skills, then decide by trigger: would the same request plausibly fire either one?

- **Same job:** recommend **merge**, or **check** the weaker one. Usage counts from [Unused Skills](unused-skills.md) help pick the survivor.
- **Same trigger, different job:** recommend sharper descriptions.
- **Family with a shared template,** such as one skill per framework: keep.

Skills with little shared wording can still overlap, so also scan the full list of names and descriptions for jobs that appear twice.

Severity: **high** when a stale copy is the one a harness loads, **medium** when two skills compete for the same requests, **low** for harmless copies.

Completion means every same-name group and every listed pair is a finding or dismissed with a reason.
