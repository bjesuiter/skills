# VoidZero playbook

Use the [prompt index](https://perf.voidzero.dev/llms.txt) as a source of experiments. Open only matching ideas, check local version support and keep the audit’s authorization and measurement rules. Vendor benchmarks cannot establish local gains.

## Feedback

- [vitest-phases](https://perf.voidzero.dev/prompts/vitest-phases.md)
- [vitest-imports](https://perf.voidzero.dev/prompts/vitest-imports.md)
- [vitest-doctor](https://perf.voidzero.dev/prompts/vitest-doctor.md)
- [vitest-file-parallelism](https://perf.voidzero.dev/prompts/vitest-file-parallelism.md)
- [vite-warmup](https://perf.voidzero.dev/prompts/vite-warmup.md)
- [vite-optimize-deps](https://perf.voidzero.dev/prompts/vite-optimize-deps.md)
- [rolldown-hook-filters](https://perf.voidzero.dev/prompts/rolldown-hook-filters.md)
- [react-compiler](https://perf.voidzero.dev/prompts/react-compiler.md)
- [chunk-import-map](https://perf.voidzero.dev/prompts/chunk-import-map.md)
- [lazy-barrel](https://perf.voidzero.dev/prompts/lazy-barrel.md)

## CI

- [vp-run-cache](https://perf.voidzero.dev/prompts/vp-run-cache.md)
- [setup-vp](https://perf.voidzero.dev/prompts/setup-vp.md)
- [vitest-sharding](https://perf.voidzero.dev/prompts/vitest-sharding.md)
- [remote-cache](https://perf.voidzero.dev/prompts/remote-cache.md)

## Selection

- [vitest-changed](https://perf.voidzero.dev/prompts/vitest-changed.md)
- [vitest-dir](https://perf.voidzero.dev/prompts/vitest-dir.md)

## Agents

- [agent-loop](https://perf.voidzero.dev/prompts/agent-loop.md)
- [oxlint-import-boundary](https://perf.voidzero.dev/prompts/oxlint-import-boundary.md)
- [oxlint-guardrails](https://perf.voidzero.dev/prompts/oxlint-guardrails.md)

## Upgrades

- [oxlint](https://perf.voidzero.dev/prompts/oxlint.md)
- [oxfmt](https://perf.voidzero.dev/prompts/oxfmt.md)
- [vite-8](https://perf.voidzero.dev/prompts/vite-8.md)
- [vitest-5](https://perf.voidzero.dev/prompts/vitest-5.md)
- [vp-pack](https://perf.voidzero.dev/prompts/vp-pack.md)
- [tsrs-check](https://perf.voidzero.dev/prompts/tsrs-check.md)
- [tsrs-lint](https://perf.voidzero.dev/prompts/tsrs-lint.md)
- [vitest-browser](https://perf.voidzero.dev/prompts/vitest-browser.md)
- [bundle-analyzer](https://perf.voidzero.dev/prompts/bundle-analyzer.md)
- [rolldown-build-report](https://perf.voidzero.dev/prompts/rolldown-build-report.md)
- [lightning-css](https://perf.voidzero.dev/prompts/lightning-css.md)

## Complexity

- [vite-plus-migrate](https://perf.voidzero.dev/prompts/vite-plus-migrate.md)
- [drop-nvm-tsx](https://perf.voidzero.dev/prompts/drop-nvm-tsx.md)
- [vp-staged](https://perf.voidzero.dev/prompts/vp-staged.md)

## Outside routine audits

Consult only for explicit bundle, delivery, scaffolding or runtime requests.

- [vite-dedupe](https://perf.voidzero.dev/prompts/vite-dedupe.md)
- [tree-shaking](https://perf.voidzero.dev/prompts/tree-shaking.md)
- [manual-code-splitting](https://perf.voidzero.dev/prompts/manual-code-splitting.md)
- [inline-chunks](https://perf.voidzero.dev/prompts/inline-chunks.md)
- [vp-create](https://perf.voidzero.dev/prompts/vp-create.md)
- [void-deploy](https://perf.voidzero.dev/prompts/void-deploy.md)
- [bundled-dev](https://perf.voidzero.dev/prompts/bundled-dev.md)
- [native-magic-string](https://perf.voidzero.dev/prompts/native-magic-string.md)
- [perf-kit-page](https://perf.voidzero.dev/prompts/perf-kit-page.md)
- [perf-kit-server](https://perf.voidzero.dev/prompts/perf-kit-server.md)
- [perf-kit-worker](https://perf.voidzero.dev/prompts/perf-kit-worker.md)

## Selective isolation

Use [vitest-selective-isolation](https://perf.voidzero.dev/prompts/vitest-selective-isolation.md) only for measured file isolation overhead. Scope `isolate: false` to a dedicated Vitest project with explicit file patterns. Verify that tests and dependencies retain no mutable state across files. Only the runtime and stateless module cache may be reused. Keep test data, fixtures and mutable resources private to each file.

Compare against isolated runs under matching conditions. Keep the exception only if the speedup repeats and affected files pass individually, in parallel and in shuffled order across multiple seeds. Record the seeds. Restore isolation if any check fails or remains unverified.
