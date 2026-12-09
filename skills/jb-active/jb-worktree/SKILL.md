---
name: jb-worktree
description: Use when creating, switching, bootstrapping, or cleaning Git worktrees, including T3 Code worktrees.
metadata:
  homepage: https://github.com/leostera/git-twig
  skill_author: bjesuiter
  clawdbot:
    emoji: "🌳"
---

# Git worktrees

In T3 Code, use the native T3 workspace tools. Outside T3 Code, prefer `git twig` for Git worktrees.

## T3 Code

- Inspect the active workspace with `t3_worktree_status` and look up branches and their checkout paths with `t3_worktree_list`.
- Move the current thread from the project checkout into a new worktree with `t3_worktree_handoff`. Pass a continuation prompt if the work should resume there. This ends the current run.
- When the user requests a separate thread, use `t3_thread_launch` with `workspaceStrategy.type: "worktree"` for a new checkout or `"existing_worktree"` and the verified path for an existing checkout. For a delegated task that needs its own checkout, use `delegate_task` with `isolation: "worktree"`.
- Honor a requested base. For independent work, start from the remote default branch when available. Use a local base when dependent work needs unpublished commits.
- Keep workspace changes within T3's tools so the thread stays bound to its checkout. If a native workspace operation is unavailable, report the limitation.
- To finish a T3 worktree and archive its thread, follow `finish-t3`. It checks for unsaved work, removes the checkout through Git, then archives the thread through T3.

## Outside T3 Code

Use [git-twig](https://github.com/leostera/git-twig) with Git 2.40 or later. See its installation instructions if `git twig` is unavailable. Use plain Git worktree commands if Twig cannot be used.

1. Run `git twig list --porcelain` to find existing checkouts. Reuse the intended checkout if it already exists and verify its branch. Manage any T3-bound checkout through T3 Code.
2. Choose the base ref and an unused destination. Run `git twig new -b feature/auth ../feature-auth origin/main` for a new branch, or `git twig new ../feature-auth feature/auth` for an existing branch. A relative destination is resolved from the checkout where you run the command.
3. Run commands with the new checkout as their working directory. Twig checks out committed files. Follow the repository setup instructions for dependencies and local configuration.

When setup calls for a dependency install, follow `package.json`'s `packageManager` declaration. Otherwise use the lockfile to select `bun install`, `pnpm install --frozen-lockfile`, or `npm ci`. If neither identifies a package manager, consult the project setup docs.

### Finish an external worktree

1. Verify the target path and branch, preserve pending changes and local files, and verify any requested merge and push. Check the equivalent changes for squash merges or cherry-picks.
2. Stop only processes associated with the target. From a surviving checkout, run `git twig remove <absolute-path>`.
3. If branch deletion is authorized, use `git branch -d <branch>` once its merge is verified. Retain the branch if safe deletion refuses. Force removal or deletion requires explicit authorization.
4. Verify the checkout is absent from `git twig list` and report the cleanup result.
