# Specialist audits

Request findings only. Reuse existing evidence and run the narrowest relevant analysis. If a necessary skill is unavailable, state the gap and what you checked directly.

- **Simplicity** — For a finished code diff with nontrivial logic or a simplification request, use `jb-simplify`. Skip prose and config-only changes.
- **Requirements** — In repos configured by `setup-matt-pocock-skills`, use Matt Pocock's external [code-review](https://github.com/mattpocock/skills/blob/main/skills/engineering/code-review/SKILL.md) for changes to business rules with ambiguous requirements or material consequences. Look for an Agent skills section in AGENTS.md or CLAUDE.md pointing to docs/agents/issue-tracker.md and docs/agents/domain.md. Setup alone never triggers a review. Supply the fixed point and spec. Keep Standards and Spec separate. Its merge-base diff through HEAD covers committed work only. Skip that invocation for local-only changes. Inspect any uncovered changes directly and report the gap.
- **Tests** — Use `jb-test-audit` for a specific coverage gap, flaky behavior, isolation risk or questionable test value. Routine test edits need only a direct check.
- **Tooling** — Use `jb-tooling-audit` when a change could materially affect builds, CI or developer workflows. Trace routine config changes locally.
- **Clawpatch** — Use `jb-clawpatch-review` only on request or for a complex final release or deployment review where cross-feature effects escape the diff. Limit it to affected features. Keep generated state outside the reviewed checkout in audit-only mode. Leave repairs to the parent.
