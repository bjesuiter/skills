---
name: jb-stack-prefs
description: Read or update JB's shared stack preferences (also called jb-pref-stacks). Use when starting a project, choosing or comparing technologies, designing a library API, or when JB asks to save or change a stack preference.
---

# JB stack preferences

The Gist is the source of truth for JB's preferences across chats. Use fresh Gist data for each request.

## Read preferences

Read the topic index, then substitute each relevant filename from the index for `<filename>`:

```bash
jb_stack_gist=https://gist.github.com/bjesuiter/048b9ef18492ef145677cd838194e53c
gh gist view "$jb_stack_gist" --filename jb-stack-preferences.md --raw
gh gist view "$jb_stack_gist" --filename '<filename>' --raw
```

- For new work, select the preferred stack for the use case, accounting for the project's constraints and JB's explicit instructions.
- For existing repositories, inspect dependencies and documented decisions before comparing them with these preferences. Explain differences and their implications. Preserve established choices unless the task includes a stack change.
- Treat recorded versions as preferences at their confirmation date. Check current official sources when release status, compatibility, or maintenance affects a recommendation.
- Treat a choice as legacy in JB's projects only when JB or a repository decision identifies it as superseded. Keep candidates and deliberate alternatives distinct from defaults.
- If the Gist is unavailable, report the access failure and distinguish any recommendation you can still make from a confirmed JB preference.

## Update preferences

When JB asks to record or change a preference, save it in the Gist from the current chat, regardless of the current project. Use `gh` authenticated as the Gist owner.

1. Clone the latest Gist into a temporary directory:

   ```bash
   jb_stack_gist=https://gist.github.com/bjesuiter/048b9ef18492ef145677cd838194e53c
   jb_stack_checkout=$(mktemp -d)
   gh gist clone "$jb_stack_gist" "$jb_stack_checkout"
   ```

2. Use the index in the clone to find the relevant topic. Update the existing entry in place. Record the use case, rationale, constraints, date, and source when available. Mark agent recommendations as candidates until JB endorses or adopts them. Keep a superseded preference only if it explains an existing project, and identify its replacement and scope. Add new topics as Markdown files and link them in the Gist index.
3. Review the diff, stage the intended files, commit, and push from the Gist checkout. A regular push protects concurrent edits. If it is rejected because the Gist advanced, reapply the intended edit to the latest version, review it, and retry. Preserve other edits and surface any conflict that requires JB's decision.
4. Re-read the affected files from the Gist with `gh gist view --filename … --raw` and confirm the saved change. Report any access or push failure if the update could not be saved.
