---
name: jb-stack-prefs
description: 'Routes stack decisions for JB to the relevant preferences, including web apps, PWAs, TypeScript libraries and CLIs. Use when starting a project, choosing or comparing technologies, designing a library API, or updating preferences.'
---

# JB stack preferences

Identify the project type and load only the references relevant to the request before choosing technologies or writing code.

For web projects, route by architecture before hosting:

- [SPA-Web](references/spa-web.md): explicit SPAs and client-only PWAs, including offline-first apps.
- [Static Web](references/static-web.md): explicitly static sites generated at build time.
- [Unified Webapp](references/unified-webapp.md): one deployment serving both browser client and server logic. Use this for an unqualified request for a new Cloudflare web app (e.g. “Erstelle ein neues Repo für eine Webapp auf Cloudflare”); an explicit SPA or static-site request takes precedence.

PWA capabilities are independent of this choice: if a PWA also needs a unified server, use Unified Webapp and design and verify offline behavior separately. Also consult Unified Webapp for remote UI data, authentication, or persistence when relevant to another web project.

Read [repository tooling preferences](references/repository-tooling.md) for linting, formatting, bundling, Vite, and test-runner selection.

Read [TypeScript CLI preferences](references/cli.md) for CLI frameworks, prompts, git hooks, and release tooling, including options under evaluation.

Read [Effect evaluation](references/effect.md) when considering Effect or proposing its adoption.

Read [JavaScript library API design](references/js-api-design.md) when starting a TypeScript or JavaScript library or designing or reviewing its public API, including its types, lifecycle, and package exports.

## Apply preferences

- For new work, select the preferred stack for the use case, accounting for the project's constraints and JB's explicit instructions.
- For existing repositories, inspect dependencies and documented decisions before comparing them with these preferences. Explain differences and their implications; preserve established choices unless the task includes a stack change.
- Separate JB's current defaults from upstream maturity and maintenance. Check current official sources when release status, compatibility, or maintenance affects a recommendation. The recorded version choices describe JB's preference at the confirmation date.
- Call a choice legacy in JB's projects only when JB or a repository decision identifies it as superseded. A different stack alone is insufficient evidence. Record replacements with their use case when confirmed.
- Keep evaluating options and deliberate alternatives distinct from defaults.

## Maintain preferences

When a discussion produces a new recommendation, record its use case, rationale, relevant constraints, date, and source in the appropriate reference. Mark an agent recommendation as a candidate until JB endorses or adopts it; JB's explicit choices are confirmed preferences.

Update an existing entry when its preference changes. Preserve a superseded choice only when it helps explain existing repositories, and name its replacement and scope. Keep each preference in one reference and add a link here when introducing another use-case group.
