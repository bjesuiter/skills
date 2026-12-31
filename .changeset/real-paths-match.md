---
"jb-skills": patch
---

Fix `jb-review` discarding findings in files with non-ASCII or special names and in paths starting with `./`, which could turn an incorrect patch into a clean result. Untracked files with such names now reach the reviewer.
