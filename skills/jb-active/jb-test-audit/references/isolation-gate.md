# Isolation Gate

Each test must reach the same result alone, in any order, and in parallel with any test the runner may schedule beside it.

Trace what each test reads and writes beyond its own scope. Flag candidates that:

- read state another test created, or assume a clean state they did not establish;
- leave behind records, files, environment variables, globals, mocks, fake timers, listeners, or processes;
- claim a fixed resource, such as a port, path, account, or record ID, that a parallel test can also claim; or
- depend on a live service, the current date, locale, or machine setup that is not part of the claim.

Retain shared fixtures that no test mutates, multi-step scenarios contained in one test, and integration tests whose purpose is to exercise the real service.

Fix ownership: give each test its own data and resources, and register cleanup that runs even when the test fails. A forced order only hides the leak. Use serial execution only for a named resource that cannot be divided.

Prove a leak by finding the smallest failing combination: alone, after the suspected neighbor, then shuffled or parallel where the runner supports it. After the fix, that combination must pass repeatedly.

Severity: **high** when a leak causes intermittent failure or lets a test pass only because of its neighbor, **medium** when it is latent.

Completion means all shared state in scope has a named owner and cleanup, or is a candidate.
