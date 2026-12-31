# bholmesdev skills

[`jb-simplify`](jb-simplify/SKILL.md) comes from [bholmesdev/skills](https://github.com/bholmesdev/skills). The pinned revision is recorded in [vendor.json5](vendor.json5). The upstream MIT license is retained in [LICENSE](LICENSE).

The import includes only `skills/simplify`, renamed to `jb-simplify` through `upstreamNames` in the manifest. It has no sibling skill dependencies. Omit `alt-text`, `done`, `free-disk-space`, `taste-review`, and `transcribe` because this import selects only `simplify`. Revisit that selection only when explicitly requested.

## Local changes

- The rename keeps Claude Code's built-in `/simplify` available. A skill with the same name replaces it.
- Keep `jb-simplify` a read-only audit for explicit requests and `jb-review`. Require diff evidence and a concrete recommendation or a reason for no change. Leave edits to the caller. Exclude docs, prose and config-only changes. A skill-doctor run on 2026-11-22 found that agents read the skill before writing code in 59 of 71 sessions, and that 15 of 20 scored sessions claimed a simplify pass with no diff read or edit.
- Retain the Efficiency and Altitude checks adapted from Claude Code's built-in `/simplify`. Reapply these changes after each refresh.
