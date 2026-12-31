# Speed audit

1. Trace a fresh worktree through dependency installation, local service startup and the first usable dev server. Separate one-time setup from recurring waits.
2. Follow a typical edit through reload, a focused test, lint, type checking and required verification. Measure time to first useful feedback and to completion. Include repeated work by agents, hooks and scripts. Account for overlapping commands.
3. Run the feedback, incremental validation and agent readiness analyses from the routing table. Add other analyses where evidence warrants them. For slow tests, separate runner startup and discovery from resource creation, data setup and execution. For example, try seeding only the rows each case needs.
4. Rank up to ten supported improvements by expected daily time saved. Multiply wall time saved per run by runs per day, label assumptions and avoid double-counting overlapping gains. When frequency is unknown, report savings per run. Keep unmeasured leads separate.

Apply the main skill’s measurement and authorization rules throughout.
