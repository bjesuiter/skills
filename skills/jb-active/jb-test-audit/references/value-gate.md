# Value Gate

**Matt Pocock’s durable minimum rule: “Tautological tests considered harmful.”**

Favor outside-in proof at the owner boundary. Optimize for confidence, not test count or deletion count.

For each new, changed, or audited test, answer:

1. What observable behavior or independently meaningful contract does it protect?
2. What credible regression would make it fail for the intended reason?
3. Why would stronger existing proof not catch that regression?
4. Is this the strongest practical owner boundary, tested outside-in where feasible?
5. Does it demand a production export, flag, wrapper, injection hook, or path with no non-test caller?

In authoring mode, add the test only when every answer supports its independent value. A bug regression must demonstrably fail against the pre-fix behavior for the intended reason and pass after the fix.

Flag candidates that:

- cannot meaningfully fail or contain no meaningful assertion;
- self-compare, reassert copied input, or derive expected values from the implementation under test;
- verify mocks, call shapes, private helpers, source text, or fixture behavior instead of observable behavior;
- fail under behavior-preserving refactors;
- duplicate stronger proof, or replay one shared contract at every layer without a distinct risk;
- require test-only production seams or keep dead production paths alive; or
- claim behavior their inputs and execution path cannot exercise.

Do not reject a test merely because it is static, slow, or source-based. Retain independent public API, protocol, configuration, migration, persistence, security, platform, generated artifact, packaging, release, architecture, or observable ordering contracts when their failure signal is meaningful.

## Evidence for Deletion

**Never delete without evidence.** Missing evidence changes the outcome to retain or investigate. Beyond the report fields, record:

- non-test callers of any production or support seam;
- stronger remaining proof at the owner boundary, or why no proof is needed;
- the likely reason the test or seam exists, from history when useful;
- maintenance and confidence risk of changing it; and
- production or test-support cleanup unlocked.

## Edits

- Rewrite implementation-coupled tests around observable owner behavior.
- Replace weaker duplicates only when the replacement supplies stronger independent proof.
- Consolidate repeated cases that protect no distinct risk.
- Remove obsolete test-only seams and newly dead code together with proven low-value tests.
- After deleting a static assertion, run the executable or generated-artifact check that now owns the contract.

Severity: **high** for false confidence or test-driven production distortion around important behavior, **medium** for fragile or duplicative maintenance with stronger proof, **low** for localized redundancy.

Completion means every test passes the gate or becomes an evidence-backed candidate.
