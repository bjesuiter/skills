---
name: jb-catch-up
description: Assess a PR, branch or thread for takeover. On a standalone “catch up” or “catch me up”, may close obsolete PRs and settle the current thread.
---

# Catch up

## Assessment

Read the source PR, branch or thread for the original goal, later corrections,
reviews, decisions and pending follow-ups. Verify the actual head and intended
base against current remote refs. Compare the goal with behavior on the base,
the proposed changes, unpushed commits and local edits including untracked files.
Check linked issues and replacement work.

Return the goal, supporting evidence, and one outcome with the next step.

- **Resolved** — All work is demonstrably delivered or obsolete. A closed PR,
  inactivity or an open replacement alone is insufficient.
- **Pending** — Identify the remaining useful changes, decisions or follow-ups.
- **Unclear** — Identify missing evidence or conflicting instructions.

For `takeover`, assessment-only calls and explicit summary-only requests, stop here.
Leave code, branches, PRs, watches and thread state untouched.

## Standalone catch-up

A plain “catch up” or “catch me up” invokes this mode.

Summarize pending or unclear work in three short lines and leave everything open.
Only for a resolved current thread, recheck PR ownership, head SHAs, base and
local status. Stop on any change or uncertainty.

Close only JB's obsolete open PRs created for this thread. Verify each closure.
Once no open work remains, stop this thread's PR watches and mark only the
current T3 thread settled with `t3_thread_organize`. On failure, stop and report
partial progress. Report the evidence, closures and settlement status.

Never rebase, push (including force-with-lease), merge, close issues, archive,
delete branches or remove worktrees during catch-up.
