---
name: jb-docs-scraper
description: Use when crawling documentation websites into local Markdown for offline reading or agent context.
---

# Documentation scraper

Run from the target project. Set `script` to this skill’s [Bun entry point](references/scrape-docs.bun.ts). Start at the documentation section root so sibling articles are in scope.

```sh
bun "$script" https://mediasoup.org/documentation/v3/ --max-pages 10
```

Use Bun and Firecrawl Local (`cargo install --locked firecrawl-local@0.1.1`). The scraper starts a temporary loopback API with Firecrawl Cloud disabled. Install Chrome or Chromium for automatic rendering. Use `--browser never` for HTTP only.

Check the saved index, a code example and the expected subpages. Firecrawl’s default `auto` can miss JavaScript additions even on a successful run. If content is missing or the user requests forced rendering, rerun with the independent Playwright fallback.

```sh
bunx --bun playwright@1.66.1 install chromium --only-shell
bun "$script" https://mediasoup.org/documentation/v3/ --browser full
```

The first command installs the browser once. Full mode loads pinned dependencies through Bun, reuses Chromium for the crawl and waits 1500 ms after each page loads. Increase `--wait-ms` for slower pages. Report any remaining gaps.

Use `--help` for filters and limits. Output mirrors URL paths under `docs/<name>/`. Reruns overwrite matching files and leave older unmatched files in place. Use a fresh `-o` directory for an exact snapshot.
