# Unified Webapp

JB uses *unified webapp* for one deployment where the same Node.js server serves the browser client and runs the server logic. Cloudflare Workers is a separate runtime target for the same deployment model: it can provide Node.js API compatibility, but it does not run Node.js. Verify required APIs against the target runtime.

- Preferred default: TanStack Start with React, especially for products (confirmed by JB on 2026-10-09). React is preferred for its library ecosystem.
- For new Cloudflare web apps, generate project-specific code on demand without a stored scaffold or fixed layout.

## Local execution

Every app must run locally from a clean checkout with one documented dev command, synthetic fixtures, and no production credentials or live cloud deployment.

- Use [MSW](https://mswjs.io/docs/integrations/browser) to mock external HTTP dependencies, especially authentication where the provider protocol permits it. Mock the provider at the network boundary, not the application guards. Keep normal session handling, token verification, and authorization. When HTTP mocks cannot exercise the normal flow, use a local test identity provider with test-only credentials and the same verification rules.
- Browser MSW only intercepts browser requests. For Node.js SSR use [MSW for Node.js](https://mswjs.io/docs/integrations/node). For Workers-specific behavior, use the local Workers runtime, emulate bindings such as D1 and R2, and use local HTTP fakes where MSW interception is unavailable.
- Exclude mocks and test credentials from production builds. Verify local startup, SSR, and signed-in, signed-out, and denied behavior when auth is present.

## Cloudflare Workers

- Use D1 for relational data (see Drizzle below), R2 for S3-style object storage, and other Cloudflare services only as needed.

## Cloudflare app deployments

Confirmed by JB on 2026-11-29.

- Deploy new Cloudflare apps directly through Alchemy. For reproducible deployments, keep the infrastructure definition and stage-aware deploy command in the repository, and use the same command in CI with lockfile-pinned dependencies.
- Keep Wrangler available for local tooling as needed; do not add a separate Wrangler deployment path.

## UI server state and SSR

Confirmed by JB on 2026-11-29 in the Cloudflare webapp stack follow-up.

- Use TanStack Query to fetch and read all remote/server data displayed in the UI. Keep static content and local UI state outside Query.
- For data needed in the initial SSR render, create a fresh `QueryClient` per server request and prefetch into it on the server. Dehydrate the server cache for transfer, then hydrate that state into the browser's `QueryClient`. In TanStack Start/Router with React, use the [Router SSR Query integration](https://tanstack.com/router/latest/docs/integrations/query) (`setupRouterSsrQueryIntegration`) to handle the transfer and hydration.
- Share query keys and options between server prefetch and UI reads. Set an explicit `staleTime` appropriate to each data set's freshness needs. On a hard reload, verify the browser reuses fresh prefetched data without a redundant immediate request, and that normal invalidation and refetch still work.

## Authentication and payments

- Preferred when enterprise authentication is required: WorkOS. Use Theo's sponsor code when signing up; verify the current code from Theo's official sponsorship material at that time. Confirmed by JB on 2026-10-09 in a follow-up to the initial discussion.
- Preferred managed SaaS authentication: Clerk, especially for the Cloudflare product stack above.
- Evaluating: Clerk for payments. JB wants to assess it; this is not an adopted payment choice.
- Preferred when JB wants to build and control authentication more directly: Better Auth with Drizzle.

## ORMs and query builders

- Preferred default for web products: Drizzle ORM.
- Deliberate alternative: Kysely with queries written by the agent, when reducing the final bundle's weight is a goal.
- Treat bundle savings as a hypothesis to check for the target build, rather than an automatic property of switching libraries.
- Choosing Kysely requires a deliberate decision and a rigid project structure that keeps database access organized. Agree on query ownership and module boundaries before spreading queries through the application.

No legacy stack choices or replacements have been identified yet.
