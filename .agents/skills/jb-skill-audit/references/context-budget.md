# Context Budget

Measure what the skill list costs in every session and how much of each description the model gets to see. Run from the `jb-skill-audit` directory:

```bash
uv run python scripts/audit_budget.py
```

Add `--repo PATH` to include a repository's project skills.

## Read the Result

- **codex** lines come from the installed CLI. When the configured list has no descriptions, Codex is set to send names only, and shortening descriptions saves nothing there. The `with descriptions` line shows what switching them on would cost.
- **claude** is the list saved in the newest session, so it can predate recent installs and removals. Start a new session for a fresh one.
- **pi** and **opencode** are estimates from the installed files.
- A **missing** or **shortened** description weakens automatic selection: the model has only the name, or the first words, to go by.
- Plugin and built-in skills count in the lists. The ranking of long descriptions covers only the installed directories.

## Recommend the Smallest Fix

Work in this order and stop when the descriptions fit:

1. **Remove** what [Unused Skills](unused-skills.md) and [Duplicate Skills](duplicate-skills.md) already settled.
2. **Set `disable-model-invocation: true`** on skills JB always starts by name. Confirm with usage first: an automatically loaded skill would stop firing.
3. **Shorten** the longest descriptions. Put the main trigger first, because the end is cut first, and keep one trigger per distinct case. Give the exact replacement text and the tokens saved.
4. **Change a harness setting,** such as Codex's `omit_skill_descriptions` feature. State the cost in tokens per session and let JB decide.

For an imported skill, name the origin: a local edit is lost at the next update.

Severity: **high** when a harness drops descriptions and skills rely on them to load, **medium** when it shortens them past their trigger, **low** when everything fits.

Completion means every harness line is explained, and each of the ten longest descriptions has a replacement or a reason to keep it.
