# Observe Events Instead of Coarse Timers

Classify every fixed duration, including those in helpers and fixtures, by what it is for:

- **Wait and hope:** a sleep gives asynchronous work time before the test acts or asserts. Candidate for **rewrite**: wait for the observable condition itself (event, promise, state, or polling assertion) with a bounded timeout.
- **Measurement window:** the duration is part of the claim, such as sampling a signal for one second. Retain it, but start it only after its precondition is observed.
- **Simulated delay:** a fake responds slowly on purpose, such as to exercise a timeout or cancellation. Retain it.
- **Real interval:** the test sits out a production schedule. Prefer fake timers or a controllable clock when that needs no production seam used only by tests; otherwise retain it.

Also flag the inverse: a test that acts or measures immediately, without waiting for its precondition.

Proof that nothing happens is a measurement window. Prefer a signal that processing has finished, then assert absence. Without one, start a bounded window once the trigger has taken effect and make it long enough for the unwanted event to occur.

Fix the missing synchronization; longer timeouts, test retries, and weaker assertions only hide it. Prove a timing fix by deliberately lengthening the suspected delay: the old test must fail reliably and the new one pass. Then remove the injected delay and repeat the new test several times.

Rate intermittent failure around important behavior **high**: it teaches people to ignore red tests.

Completion means every fixed duration in scope is classified and every hopeful wait or skipped precondition is an evidence-backed candidate.
