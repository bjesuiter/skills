# Upstream

Part of this skill is Warp's external `skill-doctor`, imported from [Warp common-skills](https://github.com/warpdotdev/common-skills/tree/8792394ff1b655e0af451b8fabb68ef0cfcbd208/.agents/skills/skill-doctor) at commit `8792394ff1b655e0af451b8fabb68ef0cfcbd208`. [LICENSE](LICENSE) is Warp's MIT license and covers those files.

## Files from Warp

| File | Local changes |
| --- | --- |
| `references/conversation-quality.md` | Was `SKILL.md`. Frontmatter removed, title and `SKILL_ROOT` adapted, commands use Bun, `--messages-only`, `commits`, and `turn_settings` documented, code quality judged from git commits |
| `scripts/collect_sessions.bun.ts`, `scripts/file_sessions.ts`, `scripts/transcript.ts` | Adds `--messages-only`, commit lists, model and effort per Codex turn, turn counts for newer Codex rollouts, and compressed `.jsonl.zst` Codex rollouts |
| `scripts/collect_sessions.test.ts` | Tests for those additions |
| `references/skill-improvements.md` | None |
| `references/supported-harnesses.md` | Lists the four supported sources |
| `scorers/*` | Uses `AGENTS.md` as the repository rules example |
| `scripts/render_report.test.ts` | Reads `references/conversation-quality.md` instead of `SKILL.md` |
| `scripts/render_report.bun.ts` | Ported to Bun TypeScript |
| `assets/pierre-diffs.js` | None |

The TypeScript port collects sessions from Claude Code, Codex, Pi and Grok Build. It omits promotional links from reports and exports. Run `bun run check:skill-audit` from the repository root to lint, type-check and test them.

Apply upstream updates by hand: diff Warp's directory between the commit above and the new one, port what is useful, then update the commit here.

## Local files

`SKILL.md`, the other references, `scripts/session_files.ts`, `scripts/skill_inventory.ts`, `scripts/audit_usage.bun.ts`, `scripts/audit_duplicates.bun.ts`, `scripts/audit_budget.bun.ts`, `scripts/collector_cli.test.ts` and `scripts/audits.test.ts` are JB's.

The duplicate check, the two evidence levels for usage, and reading Codex's list through `codex debug prompt-input` take ideas from `skill-cleaner` in [steipete/agent-scripts](https://github.com/steipete/agent-scripts) (MIT). No code was copied.
