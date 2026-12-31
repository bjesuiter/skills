# Incremental validation

Trace how the command chooses its comparison base, changed files, dependent packages and tests. Check shallow clones, renames, deletions, untracked local files and shared configuration.

Compare selected targets with the dependency graph for a leaf edit, a shared dependency edit and a global input change. Verify a known affected consumer runs. Compare with a full run and investigate omissions even when both pass. Fall back to full checks when the base or dependency coverage is uncertain. Retain required full gates.

For Vitest, see [selection probes](voidzero.md#selection).
