---
name: jb-test-audit
description: Route test-suite work to the analyses that apply. Use to audit or improve tests, remove useless or tautological ones, diagnose flaky tests, fixed waits, or order dependence, find coverage gaps, or gate newly authored or changed tests.
---

# JB Test Audit

Route each request to the analyses that apply to this codebase. Every analysis shares the evidence, edit, validation, and report steps below.

## Choose a Mode

- **Authoring:** gate every proposed or changed test before writing it.
- **Audit:** inspect a focused test surface read-only, report candidates, then edit only authorized outcomes.
- **Campaign:** when asked to audit a whole subsystem, inventory its complete test surface, split it into coherent owner-boundary batches, and run the audit procedure on one batch at a time.

State the selected mode and bounded scope. Completion means the mode and ownership boundary are explicit.

## Route to Analyses

Scan the scoped tests, their helpers, and any reported failures for each signal:

| Analysis | Applies when |
| --- | --- |
| [Value Gate](references/value-gate.md) | Tests are being written, changed, or removed, or look tautological, duplicative, or implementation-coupled |
| [Observe Events Instead of Coarse Timers](references/observe-events-instead-of-coarse-timers.md) | Tests sleep, use fixed durations, fail intermittently, or exercise asynchronous work |
| [Isolation Gate](references/isolation-gate.md) | Tests share mutable state, resources, or live services, fail intermittently, or change result with order, parallelism, or machine |
| [Test Coverage Gaps](references/test-coverage-gaps.md) | JB asks what is untested, or risky behavior or failure paths in scope have no apparent test |

Then decide per analysis:

- **Run** it when the request names it, or when the request is general and its signal is present. In authoring mode, always run the Value Gate and add the others whose signal is present.
- **Suggest** it when its signal is present but the request is about something else. Finish the requested work and leave the suggested analysis to JB.
- **Skip** it when its signal is absent.

Read the reference of each analysis you run. Completion means every analysis in the table is marked run, suggested, or skipped, with the signal that decided it.

## Inspect Before Judging

Read repository instructions, the complete tests, their production owners, entry points, callers, callees, sibling implementations, overlapping tests, CI routing, and relevant test commands. Inspect dependency source or types when a claim depends on them. Use history when it can explain the contract or seam.

Keep discovery read-only and report evidence before editing. Completion means each candidate is understood in its real call and coverage context.

## Record Candidate Evidence

Before recommending or making any deletion, record:

- exact test name and file/line reference;
- detectable failure: what it can actually catch and whether that failure is credible;
- non-test callers of any production or support seam;
- stronger remaining proof at the owner boundary, or why no proof is needed;
- relevant history when useful and the likely reason the test or seam exists;
- maintenance and confidence risk of changing it;
- recommended **retain**, **rewrite**, **replace**, or **delete** outcome and why;
- production or test-support cleanup unlocked; and
- exact focused validation command selected from repository conventions.

**Never delete without evidence.** Missing evidence changes the outcome to retain or investigate, not delete. Completion means every candidate has a complete, reviewable evidence record.

## Edit a Coherent Boundary

After findings are reviewed or edits are authorized, apply the smallest coherent outcome. For Value Gate findings:

- rewrite implementation-coupled tests around observable owner behavior;
- replace weaker duplicates only when the replacement supplies stronger independent proof;
- consolidate repeated cases when each does not protect a distinct risk; and
- remove obsolete test-only seams and newly dead code together with proven low-value tests.

Do not add a replacement that restates the same implementation. Do not broaden a focused audit to inflate cleanup totals. Completion means the diff stays within one declared ownership boundary and preserves or improves independent proof.

## Validate

Run the smallest relevant owner and sibling tests first, then the repository-required formatter, linter, type checks, broader tests, and diff checks in the documented order. Use the repository’s own commands and test runner; never invent a runner. If deleting a static assertion, run the executable or generated-artifact check that now owns the contract. Inspect the final diff and distinguish production/tooling changes from test/test-support changes.

Completion means every planned command has a recorded result, or a named blocker and residual risk.

## Report Findings First

Lead with findings, even when there are none. For each finding provide:

1. severity and value impact;
2. file/line reference and exact test;
3. evidence and detectable failure;
4. recommended retain/rewrite/replace/delete/add action; and
5. validation command.

Use the severity scale in the analysis reference where it has one. Otherwise rate test-value impact: **high** for false confidence or test-driven production distortion around important behavior, **medium** for fragile or duplicative maintenance with stronger proof, and **low** for localized redundancy.

After findings, list the applicable analyses you did not run, each with its evidence and expected benefit, so JB can choose. Then report edits made, retained candidates and why, validation commands/results, remaining risks, and follow-up boundaries. Completion means the reader can evaluate every recommendation without reconstructing the audit.
