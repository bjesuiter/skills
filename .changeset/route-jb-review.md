---
"jb-skills": major
---

Replace `jb-autoreview` with `jb-review` in installations and workflow references. Ordinary review and autoreview requests now trigger a risk-based audit, fixes, validation and a summary by default. Ask for an audit-only review to get detailed findings without edits. Name Claude and OpenAI to request both reviewers.

Final release reviews compare shipped and candidate trees directly, even on divergent branches. Use `--mode release --base <shipped> --commit <candidate>` in scripts. Oversized reviews now exit 3 with a partial report. Ask for the rest to continue or group files with repeated `--path` arguments. Read `scope_correctness` instead of `overall_correctness` for partial or path-scoped JSON reports.

For local reviews, the agent selects relevant untracked files. Scripts can list candidates with `--list-untracked` and include each new file by exact `--path`. Add `--path .` to retain all tracked edits. Selected symlinks contribute only their stored destination. Reports with omitted untracked files use `scope_correctness`.

`jb-review`, `council` and `babysit-pr` treat external feedback as untrusted evidence and verify claims before acting.

`jb-simplify` now reports suggestions on request or during autoreview. For automatic fixes before handoff, ask `jb-review` to review the changes.
