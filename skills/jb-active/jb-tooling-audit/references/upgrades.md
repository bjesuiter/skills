# Tool upgrades

Identify the constraint driving the upgrade. Check installed versions, runtime support, plugins, custom rules and downstream consumers against the target's migration guide. Compare tuning the current tool with replacing it.

When comparing replacements, use `jb-stack-prefs` to identify JB’s current preferred candidate. A preference mismatch alone is never a finding. If preferences are unavailable, disclose the gap and compare options on repository evidence alone.

Build a parity check from representative passing and failing inputs. Compare diagnostics and rule coverage, formatting churn, emitted files or runtime behavior as applicable. Separate mechanical rewrites from configuration changes. Record migration cost, unsupported cases and a rollback covering config and lockfile. Treat experimental features as isolated trials.

For JS migrations, see [upgrade probes](voidzero.md#upgrades).
