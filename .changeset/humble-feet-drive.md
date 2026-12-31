---
"jb-skills": major
---

Migrate jb-docs-scraper from Python and Crawl4AI to Bun and Firecrawl Local for HTTP-first crawling with cloud fallback disabled. Install Bun and run `cargo install --locked firecrawl-local@0.1.1`. Replace calls to `scrape_docs.py` with `bun references/scrape-docs.bun.ts URL`. For forced rendering, install Chromium with `bunx --bun playwright@1.66.1 install chromium --only-shell` and use `bun references/scrape-docs.bun.ts URL --browser full`.
