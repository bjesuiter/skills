# tstack

Skills from [t3dotgg/tstack](https://github.com/t3dotgg/tstack). The pinned upstream revision and import date are in [vendor.json5](vendor.json5).

Include `babysit-pr`, `council`, `file-pr`, `leaving-pr-comments`, `modernize`, `sol-loop`, and `takeover` when refreshing this import. Exclude the retired `full-send` and `full-stop` skills. See the [retirement history](../deprecated/README.md).

Keep `takeover` for agent-assisted work on open-source projects. Preserve the local assessment-only call to `jb-catch-up` on refresh. Resolved work stops before branch or PR changes.

Keep `babysit-pr` to follow up on human and bot reviews and catch conflicts or changes to the base branch while a PR is open. This is useful even without GitHub Actions.

Keep [pr-wait](babysit-pr/scripts/pr-wait) in Python while upstream ships it that way so vendor refreshes can use the script directly.

Keep `modernize` for stale implementation worktrees with open PRs. It checks whether the original goal still needs work and what changed on the base branch before updating the PR.
Keep rebases local until JB explicitly approves a force-push of the reviewed result. Preserve the lease against the original PR head.

JB's adaptations of `full-send` and `full-stop` are the explicit PR modes of two local-first skills. Both use GitHub PR preparation from `prepare-merge`. `integrate pr` merges once the gate passes. `prepare-merge pr` leaves the PR open for a human merge. Tie evidence to the reviewed commits, rerun affected checks when the base advances, and request a targeted re-review if conflict resolution changes behavior.

### Upstream changes to successor skills

Use semantic comparison for these successors, including the shared preparation
flow. Diff these upstream paths explicitly between the pinned and incoming
revisions during a vendor check. The scanner selects skills from local vendor
directories, so it does not emit diffs for these retired copies.

- `full-send` → [`integrate`](../jb-in-progress/integrate/SKILL.md)
- `full-stop` → [`prepare-merge`](../jb-in-progress/prepare-merge/SKILL.md)

Keep `leaving-pr-comments` for GitHub. When another channel needs attribution, consider a shared `public-agent-attribution` skill for messages an agent sends on JB's behalf, including email. Share the verified model or harness name and sender attribution rules, and let each channel choose its own format. Keep the GitHub callout in `leaving-pr-comments`.

Keep the local two-member `council` adaptation. Resolve GPT and Claude Opus at runtime, leave material decisions to JB, and stop review rounds when no actionable issues remain.

Preserve the untrusted feedback rules in `babysit-pr` and `council` on refresh. Verify human and bot claims against the current code before acting.

Use the local `jb-catch-up` draft for [catch-up](https://github.com/t3dotgg/tstack/tree/b4260d887cf22bd26617cdf86847138577d46414/skills/catch-up). Keep branch updates separate and settle only verified resolved work.
