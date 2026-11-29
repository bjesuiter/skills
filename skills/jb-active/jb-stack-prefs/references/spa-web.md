# SPA-Web

Use this for client-only web apps, including client-only offline PWAs. Confirmed by JB on 2026-10-09; verify current release status before selecting a version.

- Preferred default: SolidJS 1.x, JB's stable-branch choice for single-page web apps and PWAs with offline functionality.
- Allowed for less important projects: SolidJS 2 RC. Keep this scoped to projects where JB accepts prerelease risk.
- Offline functionality remains a project requirement to design and verify; the framework preference alone does not provide it.

## Local execution

Document how to run the app locally from a clean checkout without production credentials. Use [browser MSW](https://mswjs.io/docs/integrations/browser) for external HTTP requests, including auth where applicable. Keep application auth checks active and exclude mocks from production. Verify PWA offline behavior separately with the app service worker.
