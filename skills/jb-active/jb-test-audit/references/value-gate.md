# Value Gate

**Matt Pocock’s durable minimum rule: “Tautological tests considered harmful.”**

Each test must protect observable behavior, a credible regression, or an independently meaningful contract. Favor outside-in proof at the owner boundary. Optimize for confidence, not test count or deletion count.

For each new, changed, or audited test, answer:

1. What observable behavior or independently meaningful contract does it protect?
2. What credible regression would make it fail for the intended reason?
3. Why would stronger existing proof not catch that regression?
4. Is this the strongest practical owner boundary, tested outside-in where feasible?
5. Does it demand a production export, flag, wrapper, injection hook, or path with no non-test caller?

In authoring mode, do not add the test until every answer supports its independent value. A bug regression must demonstrably fail against the pre-fix behavior for the intended reason and pass after the fix.

Flag candidates that:

- cannot meaningfully fail or contain no meaningful assertion;
- self-compare, reassert copied input, or derive expected values from the implementation under test;
- duplicate implementation logic in assertions;
- verify mocks, call shapes, private helpers, source text, or fixture behavior instead of observable behavior;
- fail under behavior-preserving refactors;
- duplicate stronger proof at an owner boundary;
- replay one shared contract at every layer or implementation without a distinct risk;
- require test-only production seams or keep dead production paths alive; or
- claim behavior their inputs and execution path cannot exercise.

Do not reject a test merely because it is static, slow, or source-based. Retain independent public API, protocol, configuration, migration, persistence, security, platform, generated artifact, packaging, release, architecture, or observable ordering contracts when their failure signal is meaningful.

Completion means every test passes the value gate or becomes an evidence-backed candidate.
