---
name: jb-test-audit
description: Route test work to the analyses that apply. Use to audit, improve, or prune tests, diagnose flaky tests or fixed waits, find coverage gaps, or gate new or changed tests.
---

# JB Test Audit

Route each request to the analyses that apply to this codebase.

## Choose a Mode

- **Authoring:** gate every proposed or changed test before writing it.
- **Audit:** inspect a focused test surface read-only, report candidates, then edit only authorized outcomes.
- **Campaign:** for a whole subsystem, inventory its complete test surface, split it into owner-boundary batches, and audit one batch at a time.

State the mode and ownership boundary before continuing.

## Route to Analyses

Scan the scoped tests, their helpers, and reported failures for each signal:

| Analysis | Applies when |
| --- | --- |
| [Value Gate](references/value-gate.md) | Tests are being written, changed, or removed, or look tautological, duplicative, or implementation-coupled |
| [Observe Events Instead of Coarse Timers](references/observe-events-instead-of-coarse-timers.md) | Tests sleep, use fixed durations, fail intermittently, or exercise asynchronous work |
| [Isolation Gate](references/isolation-gate.md) | Tests share mutable state, resources, or live services, fail intermittently, or change result with order, parallelism, or machine |
| [Test Coverage Gaps](references/test-coverage-gaps.md) | JB asks what is untested, or risky behavior or failure paths in scope have no apparent test |

- **Run** an analysis when the request names it, or when the request is general and its signal is present. Authoring always runs the Value Gate.
- **Suggest** it when its signal is present but the request is about something else.
- **Skip** it when its signal is absent.

Read the reference of each analysis you run. Completion means every analysis is marked run, suggested, or skipped, with the deciding signal.

## Inspect Before Judging

Read repository instructions, the complete tests, their production owners and callers, overlapping tests, CI routing, and test commands. Inspect dependency source or types when a claim depends on them, and history when it can explain the contract or seam.

Stay read-only until findings are reported. Completion means each candidate is understood in its real call and coverage context.

## Edit a Coherent Boundary

Once edits are authorized, apply the smallest coherent outcome. Completion means the diff stays within the declared ownership boundary and preserves or improves independent proof.

## Validate

Run the smallest relevant owner and sibling tests first, then the repository-required checks in their documented order, using the repository’s own commands. Completion means every planned command has a recorded result, or a named blocker and residual risk.

## Report Findings First

Lead with findings, even when there are none. For each, give:

1. severity, from the analysis reference;
2. file/line reference and exact test;
3. evidence and detectable failure;
4. recommended action: **retain**, **rewrite**, **replace**, **delete**, or **add**; and
5. focused validation command.

Then list suggested analyses with their evidence and expected benefit, so JB can choose. Finish with edits made, separating production from test changes, retained candidates and why, validation results, and remaining risks.
