# Release review

## Compare what shipped with what will ship

Honor an explicit branch, PR or range. Otherwise identify the last published version of the affected product on this release line, or the deployed revision for a deployment. Verify it from release records and pin both that commit and the candidate. Keep unrelated local edits out. If the baseline is uncertain, resolve it before claiming full coverage.

Read the commit history for intent. For a whole release use `--mode release --base <released> --commit <candidate>` for the [independent review](independent-review.md). This compares the two trees directly even when the release branches diverged. If HEAD differs or the checkout is dirty, the helper runs reviewers and parallel checks in a disposable local clone of the candidate. Verify dependency setup there before relying on checks. Check interactions across groups and disclose any missing coverage.

## Look for failures across changes

Trace how merged changes work together. Follow affected user journeys across component boundaries, including unchanged consumers. Check shared contracts, migrations, mixed-version deployments and rollback where relevant.

Ask reviewers for concrete failure paths and release consequences. Use [specialists](specialists.md) only to resolve specific risks. Skip general cleanup passes. Verify each suspected blocker against the candidate and available tests.

## Keep the release decision short

In automatic mode, fix small, unambiguous bugs locally and validate them. Leave product choices to JB. Ask only when a decision blocks a safe release, grouping related questions with a recommendation and the consequence of deferring. Leave settled design choices alone.

Lead with whether any blockers remain for the reviewed range. List only demonstrated release-stopping failures, with evidence, impact and the smallest remedy. Summarize fixes and checks in one line. Flag material gaps in verification separately and distinguish pending local fixes from the candidate. Omit nits, speculative scenarios and optional improvements.

Audit-only requests preserve the candidate. Give detailed evidence for blockers and expand to lesser findings only on request.
