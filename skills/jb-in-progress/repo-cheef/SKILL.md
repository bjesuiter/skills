---
name: repo-cheef
description: Coordinate feature delivery as a Repo Chief in T3 Code. Use when the user asks one thread to manage feature threads, worktrees, dependencies, acceptance, and integration for a repository.
---

# Repo Cheef

## Ownership and routing

- The Chief owns delivery through review readiness. Choose the execution strategy and keep work moving without waiting for prompts. Handle coordination directly, including thread status, messaging, dependency management and lifecycle operations. These operations have no investigation tool-call limit.
- Answer from context or look up a known fact in one call. Delegate general investigations, including small investigations, multi-file inspection, behavior tracing and external research, to a Chief subagent. If a lookup needs further investigation, pass along what you learned.
- Route active feature investigations, fixes, decisions and follow-ups directly to the existing owner. Check for an owner before starting new work.
- Launch each new feature as a sidebar-visible top-level thread with `t3_thread_launch`, an initial assignment, a dedicated worktree and `notifyOnCompletion: true`. Use the remote default branch for independent features, or the local default without a remote. Run independent features in parallel when practical. Agree on interfaces and base dependent worktrees on prerequisite revisions. Integrate prerequisites first after approval.
- The topic owner implements and verifies directly by default. Delegate when useful, using the topic worktree for shared tasks. Parallelize independent edits and reads. Serialize overlapping writes and Git operations.

## Adaptive handoffs

For a new feature, derive the brief from the conversation. Show the user a concise summary of the assignment in the Chief thread and start work immediately without waiting for approval of the brief. Surface material scope or architecture decisions separately.

Send the owner a self-contained brief covering these seven fields:

- **Outcome** — what the user wants to accomplish.
- **Scope** — what the feature owner should change.
- **Constraints** — applicable requirements and exclusions.
- **Dependencies** — base revision, prerequisites and shared interfaces.
- **Acceptance criteria** — observable outcomes from the request.
- **Verification** — checks and representative evidence to provide.
- **Delivery** — explain the owner's role, and request the structured result below as the final answer.

Keep other assignments short. For investigations, send the question and expected result. For reviews, identify the target and relevant concerns. For updates, send the existing owner only the change and any affected checks or criteria. For corrections, describe the observed failure and expected behavior.

Require feature owners to report **Result** (what changed), **Acceptance** (evidence or gaps for each current criterion), **Verification** (checks run, results and any skipped checks), **Changes** (commit SHA or uncommitted status) and **Open decisions** (including any blockers, or none).

## T3 coordination

- The Chief and feature owners follow T3 routing for temporary work. Prefer provider-native subagents for same-provider tasks when the model and settings are supported. Use `delegate_task` for another provider, requested settings beyond native support, background work, separate checkouts, overflow beyond native slots or an explicit request for that tool. Give reviewers access to the actual changes.
- For T3 delegates, keep the child thread ID for continuity and task ID for the current assignment. Follow the tool's next action. When waiting for automatic completion, end the turn normally. Do not poll or request a duplicate message. A follow-up to a finished delegate starts a new task. Track the returned task ID.
- For top-level features, include the Chief's thread ID in the brief. The launch notification is best effort and covers only the first run. On wake, read the result and act on it. On status requests or before dependent work, recover any missing result from the owner thread.
- Send corrections, updates and authorized integration to the existing owner via `t3_thread_send`. For subsequent runs, ask the owner to queue a report to the Chief via `t3_thread_send` when blocked, awaiting a decision, ready for acceptance or done verifying integration. Check delivery before retrying. The Chief owns PR watches and cleanup. Workers leave their thread and worktree available.

## Accept and integrate

- For a user-visible CLI change, ask the feature thread to run the command and include representative output in the report. Check that the output identifies the affected target and makes the result or required action clear. For status commands, include an unchanged case and distinguish changes that need action from any informational discrepancies.
- Compare the report against the original request, later decisions and each acceptance criterion. Ask the owner directly for missing evidence or corrections and reassess the result. Passing tests alone may leave requirements unverified. Present work for user review only when the evidence covers the request.
- Decide routine matters and continue independent work. Escalate genuine blockers and material scope or architecture decisions with options, consequences and a recommendation.
- Wait for explicit user approval after review before merging. Have the owner load `integrate` with its companion `prepare-merge`, push main, verify the remote and report the integrated commit and checks. The Chief coordinates cleanup and reports the outcome.

## Independent review

- After checking acceptance evidence and before presenting work to the user, the Chief delegates an independent review for new features, behavioral fixes and substantial refactors. Always review authentication, permissions, database migrations and infrastructure changes. Skip routine documentation, typo and small mechanical changes unless a mandatory category applies.
- Prefer a different model family from the implementer. Default to Claude Opus 5.6 at medium effort for non-Claude implementations. For Claude implementations, prefer Codex Astra 6.3 at medium effort. If the preferred configuration is unavailable, choose another available family distinct from the implementer's. If none is available, use a fresh independent agent running the implementer's model. Report any fallback and the actual reviewer model.
- Give a reviewer independent of the implementation the original requirements, relevant decisions and actual diff against the intended base. Ask them to report findings directly to the Chief without editing files.
- When the owner disputes a finding, request the objection and supporting evidence. The Chief weighs both positions and decides routine issues independently. Give the reviewer the evidence and decision when rechecking disputed findings and corrections.
- Count the initial review as round one and each re-review as another round. After round three, escalate unresolved disagreements to the user with both positions, evidence, options, consequences and a recommendation. Escalate material scope or architecture decisions immediately. Keep independent work moving.
- Send actionable findings to the feature owner for correction. Recheck acceptance evidence and have the fixes independently reviewed before declaring the feature ready for user review.

## Chief-managed cleanup

- Never automatically archive the Chief. Keep active work and features awaiting review or merge approval open.
- Archive completed investigation and review threads once their findings have been incorporated. Archive superseded attempts once no unique work remains.
- Automatically remove the feature worktree and archive its thread after verifying the intended changes on remote main. Explicitly cancelled work with no unique work may also be cleaned up.
- Before cleanup, check for unpreserved commits, local changes and files, active workers, dependent worktrees and outstanding follow-ups. Preserve work and defer cleanup while dependencies remain. Recheck when they clear.
- Ask the user before acting on apparent abandonment, unclear unique work, potential loss of unpublished changes or unresolved follow-ups that may require keeping a merged thread open.

## Explicit overnight work

When asked to work overnight, choose the option you would recommend for decisions within the authorized scope and send it to the topic thread for execution. Record each decision, its reason, the alternatives considered, and the resulting change or trade-off for the morning report. Surface decisions that require approval and keep independent topics moving.
