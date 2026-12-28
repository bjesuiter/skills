# Unused Skills

Count the sessions in which each installed skill was used. Run from the `jb-skill-audit` directory:

```bash
uv run python scripts/audit_usage.py --days 90 --json "$(mktemp -d)/usage.json"
```

Add `--repo PATH` for a repository's project skills and `--no-global` to leave out the global ones. The scan streams every Codex, Claude Code, and Pi session in the window, including subagents and compressed Codex rollouts.

## Read the Result

- **no-evidence:** no sign of the skill in the scanned sessions.
- **touched-only:** its files were edited, compared, or listed in bulk, but it was never clearly loaded. An earlier or current audit causes this too.
- **used:** it was invoked, injected, or its installed `SKILL.md` was read.

Treat `used` with one or two sessions as weak: several rarely used skills with the same last date usually come from one review of the skills themselves.

Usage is counted per name across all harnesses, and a project skill with the same name counts too. Skills that come from plugins are not listed.

## Judge Each Candidate

Before reporting a candidate, check:

1. **Coverage.** Name each source, its start date, and every `MISSING` line. A source marked `HISTORY STARTS INSIDE WINDOW` cannot prove disuse before that date.
2. **Age.** `copy from` is the date of the current files, and a reinstall resets it. Look up the real introduction date when a recent one would explain the disuse.
3. **Purpose.** Read the description. Skills for rare but urgent work, such as migrations, incidents, or releases, are expected to be idle.
4. **Dependents.** `named by` lists skills that mention it; a router or sibling may need it.
5. **Cost.** A `manual-only` skill keeps its description out of the model's context where the harness supports that, so removing it gains little.

Also compare the installed names, used ones included, with the [retired skills](../../../../skills/deprecated/README.md). A retired skill that is still installed is a finding even when it is used: recommend its replacement.

Group skills that share a source or product, so JB can decide once per group.

Severity: **high** when a retired skill is still being loaded, **medium** when an idle skill also overlaps a used one, **low** otherwise.

Completion means every `no-evidence` and `touched-only` skill is reported as **check** or **keep** with a reason.
