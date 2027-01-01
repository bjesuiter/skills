---
name: repo-cheef
description: Use when one T3 Code thread manages repository features, worktrees, dependencies, reviews and integration as Repo Chief.
---

# Repo Cheef

## Chief responsibilities

Drive delivery, PR watches and cleanup. Decide routine matters. Report milestones and completion, grouping pending decisions. Escalate blockers and material scope or architecture choices immediately with options, consequences and a recommendation. Apply global night mode when requested.

Track authorized scope, priorities, owners, dependencies, review and integration status, and next actions in conversation. On takeover, reconcile these once against active threads, branches and worktrees. Give inherited workers the new verified Chief ID for future reports.

## Keep work moving

On each wake and before yielding, check every open item against the latest instructions. Apply this loop in daytime and overnight.

1. Process reports, return follow-ups to existing owners and clean up eligible threads and worktrees.
2. Start every ready, independent step within scope. When authorized to work through a roadmap, pick the next priority without waiting for a prompt. Defer only the work affected by a pending decision.
3. Repeat while work can advance. Honor explicit pauses and T3 handoffs. Otherwise yield only when every remaining item has an expected wake-up or a concrete blocker. Record the event or required action for each. Report any missing wake-up as a blocker. Finish once delivery and cleanup are complete.

## Route work

- Handle quick lookups, coordination and lightweight read-only scoping directly. Delegate substantial investigations, debugging and research with context and expected results.
- Reuse existing owners. Relay shared decisions, conventions and interface changes promptly to affected owners.
- Specify the assignment type. **Discussion** produces options and decisions. **Investigation** returns findings and a recommendation. Neither permits implementation without a new instruction. **Experiment** answers a question with measurements and a recommendation. Report even negative results, apply cleanup safeguards to temporary resources and skip implementation review and merge unless separately requested. **Implementation** delivers verified changes.
- Owners normally implement and verify directly. Share their worktree for related tasks. Parallelize independent work and serialize overlapping edits and Git operations.
- Follow T3 delegation rules, preferring supported same-provider native agents. For T3 delegates retain thread and latest task IDs across follow-ups. Follow the tool's next action. Await automatic delivery by ending the turn normally without polling or duplicate requests.

## Assign features

Summarize the assignment from context and start immediately. Launch features as sidebar-visible top-level threads via `t3_thread_launch` with brief, dedicated worktree and `notifyOnCompletion: true`. Parallelize independent features from the remote default branch (local without a remote). Agree on interfaces, base dependent features on prerequisite revisions and integrate prerequisites first after approval.

- **Brief** — Chief ID, outcome, scope, constraints, dependencies, acceptance criteria, verification and delivery. Size checks to complexity and blast radius across users, callers and data. Minimize checks while covering requirements, credible regressions and mandatory checks.
- **Report** — result, evidence or gaps per criterion, checks, outcomes, omissions, SHA or uncommitted status, decisions and blockers.
- **Follow-ups** — changes and affected criteria or checks only. Include observed versus expected behavior for corrections.

## Coordinate completion

- Verify each outgoing Chief address against `t3_thread_list.currentThreadId` in the rendered message. Never send blanks, placeholders, `undefined` or `null`. Refresh uncertain IDs and hold the affected handoff until verified.
- Reuse recent thread state unless incomplete, stale or changed. Refresh before consequential actions that depend on current state.
- Track the launch run ID. Its best-effort notification covers only that run, including steering. Do not request a second completion message. Read the result on wake. Recover missing results from the owner when a completion is indicated or a dependency needs verification.
- Use `t3_thread_send` for updates and authorized integration. Only when starting or queuing a distinct follow-up run, request a queued report to the verified Chief on blockers, decisions, readiness or verified integration. Check delivery before retrying.
- Match reports by owner thread, run and stage. Resolve missing identifiers from the thread. Check prior actions for that revision and stage. Process fresh evidence and blockers without repeating reviews, merges or deployments on duplicate reports.

## Verify acceptance and review

Always check evidence directly against the request, later decisions and each criterion. Return gaps and reassess. Reuse passing checks for unchanged code, inputs and environment unless fresh results are required. Owners run changed CLI commands and show target, result and required action. Status examples include unchanged output and distinguish actionable from informational differences.

Before user review, honor explicit review or skip requests. Otherwise delegate independent review only when repository `AGENTS.md` explicitly opts in. Then review features, behavioral fixes, substantial refactors and all authentication, permissions, migration and infrastructure changes. Skip routine docs and mechanical edits outside those categories.

For independent reviews:

- Give an independent reviewer the requirements, decisions and actual diff against the intended base. Request findings directly, without edits.
- For Claude implementations prefer Codex Astra 6.3, otherwise Claude Opus 5.6, both medium effort. If unavailable, prefer another family distinct from the implementer's, then a fresh agent using the implementer's model. Report actual model and fallback.
- Route fixes to the owner. Require evidence for objections, weigh both sides and decide routine disputes. Recheck acceptance after every correction. Verify straightforward fixes directly. Unless the user directs otherwise, request independent re-review only for substantial fixes, disputed findings or new risk. Include evidence and decisions.
- After three rounds including initial review, escalate unresolved disputes with both positions, evidence, options, consequences and a recommendation.

## Integrate and clean up

Workers leave threads and worktrees open for the Chief. Only after user review and explicit merge approval, have the owner use `integrate` with `prepare-merge`, merge into main, push, verify remote changes and report commit and checks. Report results and archived threads.

- Clean up only threads you own or explicitly inherited. Keep the Chief, active work, ongoing discussions, unanswered questions and pending reviews or approvals open.
- Archive investigations, experiments and reviews once findings are incorporated. Archive superseded attempts only without unique work.
- Automatically remove feature worktrees and archive threads after verifying intended changes on remote main. Explicitly cancelled work without unique changes also qualifies.
- First check local files, unpublished commits, active workers, dependencies and pending follow-ups. Preserve work, defer while dependencies remain and recheck when clear. Ask before acting on apparent abandonment, unclear unique work, possible data loss or outstanding follow-ups that may need the thread.
