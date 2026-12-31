---
name: jb-skill-audit
description: Route skill reviews to the analyses that apply. Use to audit installed or repo skills, find unused or duplicate skills, measure what the skill list costs in context, check a skill's writing, or grade skills from real conversations.
metadata:
  internal: true
---

# JB Skill Audit

Route each request to the analyses that apply, then propose changes for JB to decide.

The scripts require Bun. Install `zstd` to include compressed Codex sessions.

## Set the Scope

Audit JB's global skills unless the request names a repository, directory, or skill. State the scope before continuing.

## Route to Analyses

| Analysis | Question | Signal |
| --- | --- | --- |
| [Unused Skills](references/unused-skills.md) | Which skills does nobody use? | Many skills installed, or a skill looks obsolete |
| [Duplicate Skills](references/duplicate-skills.md) | Which skills are copies or overlap? | Same name in several places, similar descriptions, or the wrong skill fires |
| [Context Budget](references/context-budget.md) | What does the skill list cost, and which descriptions get cut? | Many skills, long descriptions, or a skill that should fire does not |
| [Writing Quality](references/writing-quality.md) | Is a skill too long or unclear? | A named skill is long, vague, or repeats itself |
| [Conversation Quality](references/conversation-quality.md) | Do the skills work in real conversations? | Skills load but the work still goes wrong |

- **Run** an analysis when the request names it, or when the request is general and its signal is present.
- **Suggest** it when its signal is present but the request is about something else.
- **Skip** it when its signal is absent.

Conversation Quality is expensive: run it only when JB explicitly asks for it, and otherwise suggest it at most.

Read the reference of each analysis you run. Completion means every analysis is marked run, suggested, or skipped, with the deciding signal.

## Guardrails

- **Propose only.** Audits are read-only for skills. Change or delete one only after JB approves that specific change.
- **Keep histories local.** Conversation content stays on this machine and out of the repository. Write generated files to a fresh temporary directory, and report counts, dates, and skill names.

## Report

Lead with the findings JB should decide on, strongest evidence first. For each, give the skill and its path, the evidence, and one recommendation: **keep**, **check**, **merge**, **rewrite**, or **remove**. Recommend **remove** only for a redundant copy whose replacement you have verified; unused alone means **check**.

Then state what the audit covered and missed, and list the suggested analyses with their signal.

For an approved change, find the skill's origin first (this repo, a vendored source, or an external installer) and change it there, so the next install does not bring the old version back.
