# Observe Events Instead of Coarse Timers

Classify every fixed duration, including those in helpers and fixtures, by purpose:

- **Wait and hope:** a sleep gives asynchronous work time before the test acts or asserts. Rewrite it to wait for the observable condition (event, promise, state, or polling assertion) with a bounded timeout.
- **Measurement window:** the duration is part of the claim, such as sampling a signal for one second. Retain it, but start it only after its precondition is observed.
- **Simulated delay:** a fake responds slowly on purpose, such as to exercise a timeout or cancellation. Retain it.
- **Real interval:** the test sits out a production schedule. Prefer fake timers or a controllable clock when that needs no test-only production seam; otherwise retain it.

Also flag the inverse: a test that acts or measures without waiting for its precondition.

To prove that nothing happens, wait for a signal that processing has finished, then assert absence. Without such a signal, use a measurement window that starts once the trigger has taken effect and is long enough for the unwanted event to occur.

Longer timeouts, test retries, and weaker assertions only hide missing synchronization. Prove a fix by deliberately lengthening the suspected delay: the old test must fail reliably and the new one pass. Then remove the injected delay and repeat the new test several times.

Severity: **high** for intermittent failure around important behavior, **medium** for a latent race, **low** for a wait that only costs time.

Completion means every fixed duration in scope is classified and every hopeful wait or skipped precondition is a candidate.
