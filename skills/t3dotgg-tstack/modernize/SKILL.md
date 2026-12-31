---
name: modernize
description: Use when asked to modernize or rebase a pull request.
---

# Modernize

Check whether the PR still belongs in the product before rebasing it.

## Check intent and drift

Fetch the actual base and PR head. Record the head repository, branch, SHA
and merge base. Read the PR, linked issues, commits, reviews, checks and full
diff. State the smallest goal that explains the proposed change.

Inspect base changes since divergence and related merged or open PRs.

- Has another change solved or replaced the problem?
- Have APIs, types, schemas, dependencies or ownership boundaries changed?
- Was the affected code moved, deleted or deliberately simplified?
- Would this restore old behavior or duplicate an existing implementation?
- Does the benefit still justify the maintenance cost?

## Choose a disposition

Keep the original scope. Leave merging, closing and retargeting to separate
requests. Only comment when asked, using `leaving-pr-comments`.

- **CLOSE** if the PR is obsolete or no longer worth its cost. Cite evidence
  and stop before rebasing.
- **REWORK** if the goal holds but the design no longer fits. Explain the
  smallest rewrite and stop unless the user requested that work.
- **MODERNIZE** if the goal and design still fit. Start a local branch at the
  recorded head, using a disposable worktree if the checkout is dirty or busy.
  Rebase onto the fetched base. Preserve intent and newer invariants when
  resolving conflicts. Reassess the decision if product or architecture
  conflicts emerge. Inspect `git range-diff` and the final diff for lost intent
  or reintroduced behavior. Run focused checks.

## Report before publishing

Lead with the disposition, reason and PR link. Summarize base changes,
conceptual conflicts, local results, checks, gaps and the remaining decision.
Stop with the changes local.

For a rebased branch, wait for explicit force-push approval for this result.
Verify HEAD still matches the approved commit. Push to the recorded
PR head repository with `--force-with-lease=refs/heads/<branch>:<pre-rebase-sha>`
and `HEAD:refs/heads/<branch>`. If the lease fails, fetch, reassess and seek
fresh approval. Report the push outcome.
