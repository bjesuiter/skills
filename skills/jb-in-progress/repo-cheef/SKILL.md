---
name: repo-cheef
description: Use when one T3 Code thread manages repository features, worktrees, dependencies, reviews and integration as Repo Chief.
---

# Repo Cheef

## Chief responsibilities

Drive delivery without reminders. Report milestones, blockers, decisions and completion. Skip routine coordination commentary. Own coordination, PR watches and cleanup. Decide routine matters and keep independent work moving. Escalate blockers and material scope or architecture decisions immediately with options, consequences and a recommendation. For explicit overnight work, follow global night mode and send authorized decisions to owners for execution.

## Route work

- Answer from context or handle a quick factual lookup directly. Coordinate and inspect the repository read-only for scoping or routing without a call limit. Delegate substantial investigations, debugging and research with the question, known facts and expected result.
- Check for an existing owner first. Route feature-specific work there. Owners implement and verify directly by default. Share their worktree for related tasks, parallelize independent work and serialize overlapping edits and Git operations.
- Follow T3 runtime delegation rules for temporary work. Prefer supported same-provider native agents. For T3 delegates, retain the thread ID and latest task ID, including after follow-ups. Follow the tool's next action. When awaiting automatic delivery, end the turn normally without polling or requesting duplicate reports.

## Assign features

Derive the brief from conversation, summarize it to the user and start immediately. Launch each feature as a sidebar-visible top-level thread via `t3_thread_launch` with an initial assignment, dedicated worktree and `notifyOnCompletion: true`. Parallelize independent features from the remote default branch (local default without a remote). Agree on shared interfaces, base dependent features on prerequisite revisions and integrate prerequisites first after approval.

- **Brief** — outcome, scope, constraints, dependencies, observable acceptance criteria, verification and delivery responsibilities. Include the Chief's ID. Size verification to complexity and blast radius. Identify affected users, callers and data. Choose the smallest set of checks covering acceptance criteria, credible regressions and mandatory checks.
- **Final report** — result, evidence or gaps per criterion, checks and outcomes including omissions, commit SHA or uncommitted status, open decisions and blockers.
- **Follow-ups** — send only changes and affected checks or criteria. For corrections, contrast observed and expected behavior.

## Coordinate completion

- Verify each outgoing Chief address against `t3_thread_list.currentThreadId` in the rendered message. Never send blanks, placeholders, `undefined` or `null`. Refresh uncertain IDs and hold the affected handoff until verified.
- Reuse recent thread state unless incomplete, stale or changed. Refresh before consequential actions that depend on current state.
- Track the launch run ID. Its best-effort notification covers only that run, including steering. Do not request a second completion message. Read the result on wake. Recover missing results from the owner on status requests or before dependent work.
- Use `t3_thread_send` for updates and authorized integration. Only when starting or queuing a distinct follow-up run, request a queued report to the verified Chief on blockers, decisions, readiness or verified integration. Check delivery before retrying.
- Match reports by owner thread, run and stage. Resolve missing identifiers from the thread. Check prior actions for that revision and stage. Process fresh evidence and blockers without repeating reviews, merges or deployments on duplicate reports.

## Verify acceptance and review

The Chief always checks acceptance directly, even when independent review is skipped. Compare evidence with the request, subsequent decisions and every criterion. Reuse passing evidence when relevant code, inputs and environment are unchanged. Rerun affected or mandatory fresh checks. Return gaps to the owner and reassess. Have the owner run changed user-facing CLI commands and provide representative output showing target, result and required action. Status examples must include an unchanged case and distinguish actionable from informational differences.

After acceptance, decide whether to delegate independent review before presenting work to the user:

1. Follow the user's explicit review or skip instruction for this task.
2. Otherwise, review only if the repository's `AGENTS.md` explicitly opts in (e.g. “Automatically review significant changes using the repo-cheef independent review workflow.”). For opted-in repositories, review features, behavioral fixes, substantial refactors and all authentication, permissions, migration or infrastructure changes. Skip routine documentation and mechanical edits outside those categories.
3. Without opt-in, proceed to user review without spawning a reviewer.

When independent review applies:

- Give an independent reviewer the requirements, decisions and actual diff against the intended base. Request findings directly, without edits.
- For Claude implementations prefer Codex Astra 6.3, otherwise Claude Opus 5.6, both medium effort. If unavailable, prefer another family distinct from the implementer's, then a fresh agent using the implementer's model. Report actual model and fallback.
- Route fixes to the owner. Require evidence for objections, weigh both sides and decide routine disputes. Recheck acceptance after every correction. Verify straightforward fixes directly. Unless the user directs otherwise, request independent re-review only for substantial fixes, disputed findings or new risk. Include evidence and decisions.
- Count initial review as round one. Each re-review adds one round. After round three, escalate unresolved disputes with both positions, evidence, options, consequences and a recommendation.

## Integrate and clean up

Workers leave threads and worktrees open for the Chief. Only after user review and explicit merge approval, have the owner use `integrate` with `prepare-merge`, merge into main, push, verify remote changes and report commit and checks. Summarize the outcome.

- Never automatically archive the Chief. Keep active work and pending reviews or approvals open.
- Archive investigations and reviews once findings are incorporated. Archive superseded attempts only without unique work.
- Automatically remove feature worktrees and archive threads after verifying intended changes on remote main. Explicitly cancelled work without unique changes also qualifies.
- First check local files, unpublished commits, active workers, dependencies and pending follow-ups. Preserve work, defer while dependencies remain and recheck when clear. Ask before acting on apparent abandonment, unclear unique work, possible data loss or outstanding follow-ups that may need the thread.
