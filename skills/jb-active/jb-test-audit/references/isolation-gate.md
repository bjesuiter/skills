# Isolation Gate

Each test must reach the same result alone, in any order, and alongside every test the runner may execute in parallel.

Trace what each test reads and writes beyond its own scope. Flag candidates that:

- read state another test created, or assume a clean state they did not establish;
- leave behind records, files, environment variables, globals, mocks, fake timers, listeners, or processes;
- claim a fixed shared resource, such as a port, path, account, or record ID, that a parallel test can also claim; or
- depend on a live external service, the current date, locale, or machine setup without that being part of the claim.

Retain shared fixtures that no test mutates, deliberate multi-step scenarios contained in one test, and integration tests whose purpose is to exercise the real service.

Fix ownership of the state: give each test its own data and resources, establish preconditions in setup, and register cleanup so it runs even when the test fails. Forcing serial execution or a fixed order only hides the leak; use serial execution only for a resource that cannot be divided, and name that resource.

Prove a leak by finding the smallest combination that fails: run the test alone, then after the suspected neighbor, then in shuffled or parallel order where the runner supports it. After the fix, the same combination must pass repeatedly.

Rate a leak **high** when it causes intermittent failure or lets a test pass only because of its neighbor, and **medium** when it is latent.

Completion means every piece of shared state in scope has a named owner and cleanup, or is an evidence-backed candidate.
