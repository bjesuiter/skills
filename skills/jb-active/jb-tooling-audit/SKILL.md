---
name: jb-tooling-audit
description: Find ways to speed up local development or audit repository tooling for slow local checks or builds, inefficient CI, incremental validation gaps, agent setup problems, redundant tools, or migration opportunities.
---

# JB Tooling Audit

Name the package or workflow in scope and the outcome to preserve. Read repository instructions, manifests, lockfiles, scripts and CI definitions. Trace the actual commands from entry point to underlying tool.

## Choose a mode

- **Speed** — For `$jb-tooling-audit speed` or broad requests to accelerate local development, follow [Speed audit](references/speed-audit.md) even without reported symptoms.
- **Diagnostic** — Default for general reviews and specific bottlenecks. Route by evidence below.

## Route by evidence

| Analysis | Signal |
| --- | --- |
| [Feedback speed](references/feedback.md) | Slow startup, rebuilds, checks, test discovery or barrel imports |
| [CI efficiency](references/ci.md) | Queueing, repeated setup, cache misses or uneven jobs |
| [Incremental validation](references/incremental.md) | Small edits trigger full runs or affected consumers escape checks |
| [Agent readiness](references/agents.md) | Unclear setup, interactive commands, ambiguous failures or prose-only rules |
| [Tool upgrades](references/upgrades.md) | Proposed migration, unsupported version or measured tool bottleneck |
| [Toolchain complexity](references/complexity.md) | Overlapping tools, wrappers, hooks or conflicting configuration |

In diagnostic mode, run requested analyses and all matches for general audits. Suggest adjacent matches on focused requests. Skip the rest.

In both modes, read only the references you run. Route test quality and isolation concerns to jb-test-audit. Keep module design outside this audit.

## Preserve test isolation in both modes

Keep setup, actions and assertions visible in each test function, even when setup repeats. Optimize measured setup costs in place. Prefer real dependencies and avoid introducing mocks for speed. Share only demonstrably expensive resources within one test file, with independent per-test state and cleanup. Verify affected cases alone and in parallel where supported.

Keep Vitest file isolation enabled by default. If profiling identifies isolation as a bottleneck, apply the [selective isolation criteria](references/voidzero.md#selective-isolation).

## Measure and verify

1. Audit read-only. Use existing traces or safe, non-mutating commands. For checks that write outputs, use a disposable copy with equivalent inputs. Record the command, working directory, versions, workload, cache state and result. Separate cold and warm runs. Repeat noisy timings and report median, range and sample count.
2. Report findings before edits. For each, cite file and line, observed cost or failure, affected users, smallest remedy and validation command. Rank by impact and frequency. Label missing measurements and give a reproducible probe. Keep estimates separate from observations.
3. When changes are authorized, vary one factor at a time. Repeat the baseline under matching conditions and compare diagnostics, test selection, artifacts and exit status as applicable. Run repository-required checks. Flag any lost guarantees or inconclusive gains.

Lead with findings or state that none were confirmed. Include a compact run/suggest/skip summary with reasons. For edits, show before/after results, remaining risks and how to roll back.
