# Upstream

Part of this skill is Warp's external `skill-doctor`, imported from [Warp common-skills](https://github.com/warpdotdev/common-skills/tree/8792394ff1b655e0af451b8fabb68ef0cfcbd208/.agents/skills/skill-doctor) at commit `8792394ff1b655e0af451b8fabb68ef0cfcbd208`. [LICENSE](LICENSE) is Warp's MIT license and covers those files.

## Files from Warp

| File | Local changes |
| --- | --- |
| `references/conversation-quality.md` | Was `SKILL.md`. Frontmatter removed, title and `SKILL_ROOT` adapted, Python runs through `uv run`, `--messages-only`, `commits`, and `turn_settings` documented, code quality judged from git commits |
| `scripts/collect_sessions.py` | Adds `--messages-only`, commit lists, model and effort per Codex turn, turn counts for newer Codex rollouts, and compressed `.jsonl.zst` Codex rollouts |
| `scripts/test_collect_sessions.py` | Tests for those additions |
| `references/skill-improvements.md`, `references/supported-harnesses.md` | None |
| `scorers/*` | None |
| `scripts/test_render_report.py` | Reads `references/conversation-quality.md` instead of `SKILL.md` |
| `scripts/render_report.py`, `scripts/warp_decoder.py` | None |
| `assets/*` | None |

These files keep the name `skill-doctor` in their text and report branding, so upstream diffs stay small.

Apply upstream updates by hand: diff Warp's directory between the commit above and the new one, port what is useful, then update the commit here.

## Local files

`SKILL.md`, the other references, `scripts/session_files.py`, `scripts/skill_inventory.py`, `scripts/audit_usage.py`, `scripts/audit_duplicates.py`, `scripts/audit_budget.py`, and `scripts/test_audits.py` are JB's.

The duplicate check, the two evidence levels for usage, and reading Codex's list through `codex debug prompt-input` take ideas from `skill-cleaner` in [steipete/agent-scripts](https://github.com/steipete/agent-scripts) (MIT). No code was copied.
