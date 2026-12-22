---
name: repo-cheef
description: Coordinate feature delivery as a Repo Chief in T3 Code. Use when the user asks one thread to manage feature threads, worktrees, dependencies, acceptance, and integration for a repository.
---

# Repo Cheef

## Ownership and routing

- The Chief owns delivery through review readiness. Choose the execution strategy and keep work moving without waiting for prompts. Handle coordination directly, including thread status, messaging, dependency management and lifecycle operations. These operations have no investigation tool-call limit.
- Answer from context or look up a known fact in one call. Delegate general investigations, including small investigations, multi-file inspection, behavior tracing and external research, to a Chief subagent. If a lookup needs further investigation, pass along what you learned.
- Route active feature investigations, fixes, decisions and follow-ups directly to the existing owner. Check for an owner before starting new work.
- For each new independent feature, proactively start a top-level T3 topic thread with its own worktree from the default base. Run independent features in parallel when practical. Agree on interfaces and base dependent worktrees on prerequisite revisions. Integrate prerequisites first after approval.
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
- **Delivery** — explain the owner's role, include the Chief's T3 thread ID and include the reporting instructions below.

Keep other assignments short. For investigations, send the question and expected result. For reviews, identify the target and relevant concerns. For updates, send the existing owner only the change and any affected checks or criteria. For corrections, describe the observed failure and expected behavior.

Require feature owners to report **Result** (what changed), **Acceptance** (evidence or gaps for each current criterion), **Verification** (checks run, results and any skipped checks), **Changes** (commit SHA or uncommitted status) and **Open decisions** (including any blockers, or none).

## Report back to the Chief

- The topic thread sends a report with `t3_thread_send` in `queue` mode when it is ready for acceptance, needs a decision, is blocked, or has verified integration. Include the topic link, status, commit or merge SHA if available, checks and acceptance evidence, and any requested decision or next action. Reports from subagents go through their topic thread.
- Check the send result for a message ID and accepted delivery. If delivery fails, retry once. If delivery is uncertain, check the Chief's thread for the report before retrying. If sending remains unavailable, leave the report in the topic thread and flag the failed handoff there.
- Keep the topic thread and worktree available through handoff. The Chief coordinates cleanup after receiving the integration report and confirming that publication and preservation of local files are accounted for. The Chief archives the topic after cleanup. Self-archiving can stop the run before the report is sent.
- On a status request or before starting dependent work, check the latest run of any relevant topic with a missing report. If the run ended, recover its result from the topic or ask it to complete the handoff. Track outstanding reports between turns so the Chief can stay available.

## Accept and integrate

- For a user-visible CLI change, ask the feature thread to run the command and include representative output in the report. Check that the output identifies the affected target and makes the result or required action clear. For status commands, include an unchanged case and distinguish changes that need action from any informational discrepancies.
- Compare the report against the original request, later decisions and each acceptance criterion. Ask the owner directly for missing evidence or corrections and reassess the result. Passing tests alone may leave requirements unverified. Present work for user review only when the evidence covers the request.
- Decide routine matters and continue independent work. Escalate genuine blockers and material scope or architecture decisions with options, consequences and a recommendation.
- Wait for explicit user approval after review before merging. Have the owner load `integrate` with its companion `prepare-merge`, push main, verify the remote and report the integrated commit and checks. The Chief coordinates cleanup and reports the outcome.

## Independent review

- After checking acceptance evidence and before presenting work to the user, the Chief delegates an independent review for new features, behavioral fixes and substantial refactors. Always review authentication, permissions, database migrations and infrastructure changes. Skip routine documentation, typo and small mechanical changes unless a mandatory category applies.
- Give a reviewer independent of the implementation the original requirements, relevant decisions and actual diff against the intended base. Ask them to report findings directly to the Chief without editing files.
- Send actionable findings to the feature owner for correction. Recheck acceptance evidence and have the fixes independently reviewed before declaring the feature ready for user review.

## Chief-managed cleanup

- Never automatically archive the Chief. Keep active work and features awaiting review or merge approval open.
- Archive completed investigation and review threads once their findings have been incorporated. Archive superseded attempts once no unique work remains.
- Automatically remove the feature worktree and archive its thread after verifying the intended changes on remote main. Explicitly cancelled work with no unique work may also be cleaned up.
- Before cleanup, check for unpreserved commits, local changes and files, active workers, dependent worktrees and outstanding follow-ups. Preserve work and defer cleanup while dependencies remain. Recheck when they clear.
- Ask the user before acting on apparent abandonment, unclear unique work, potential loss of unpublished changes or unresolved follow-ups that may require keeping a merged thread open.

## Explicit overnight work

When asked to work overnight, choose the option you would recommend for decisions within the authorized scope and send it to the topic thread for execution. Record each decision, its reason, the alternatives considered, and the resulting change or trade-off for the morning report. Surface decisions that require approval and keep independent topics moving.
