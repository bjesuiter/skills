# CI efficiency

Trace a representative run from trigger to required result. Separate queue time, setup, execution and artifact transfer. Identify the longest dependency chain and compare it with total runner minutes before proposing parallelism or sharding.

For caching, enumerate inputs including tool versions, environment and generated dependencies. Compare restore cost with recomputation. Verify an unchanged hit and a changed-input miss against clean outputs. Keep untrusted jobs from populating trusted caches. Preserve required job names and failure propagation.

For Vite+ or Vitest, see [CI probes](voidzero.md#ci).
