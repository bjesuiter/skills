#!/usr/bin/env bun
import { parseArgs } from "node:util";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";

const usage = `bun scrape-docs.bun.ts URL [options]
  -o, --output DIR       Default docs/<last two URL segments>
  --max-depth N          Link depth from start (default 6)
  --max-pages N          Distinct URLs attempted (default 500)
  --url-pattern GLOB     Filter follow-up URLs within the start path (* spans /)
  --browser MODE         auto (Firecrawl), never (HTTP), full (Playwright, alias always)
  --wait-ms N            Extra wait after page load in full mode (default 1500)
  -q, --quiet            Only print warnings and errors`;

type Page = { url: string; markdown: string; links: string[]; engine: string };
type Reader = {
  read: (url: string) => Promise<Page>;
  close: () => Promise<void>;
};

async function firecrawl(mode: string): Promise<Reader> {
  const binary = Bun.which("firecrawl-local");
  if (!binary)
    throw Error(
      "Install Firecrawl Local with cargo install --locked firecrawl-local@0.1.1",
    );
  // Firecrawl 0.1.1 reports port 0 literally. Reserve a free port, then verify its bind.
  const socket = Bun.listen({
    hostname: "127.0.0.1",
    port: 0,
    socket: { data() {} },
  });
  const port = String(socket.port);
  socket.stop(true);
  const base = "http://127.0.0.1:" + port;
  const token = crypto.randomUUID();
  const child = Bun.spawn(
    [binary, "serve", "--browser", mode, "--port", port],
    {
      env: {
        ...process.env,
        FIRECRAWL_CLOUD: "off",
        FIRECRAWL_LOCAL_TOKEN: token,
      },
      stdout: "ignore",
      stderr: "pipe",
    },
  );
  const stop = () => {
    if (child.exitCode === null) child.kill("SIGTERM");
  };
  process.on("exit", stop);
  async function close() {
    process.off("exit", stop);
    stop();
    await child.exited;
  }
  const stderr = Readable.fromWeb(child.stderr);
  const lines = createInterface({ input: stderr });
  const timer = setTimeout(() => child.kill("SIGKILL"), 10000);
  try {
    for await (const line of lines) {
      if (line.trim() === "firecrawl-local listening on " + base) {
        return {
          close,
          async read(url) {
            const response = await fetch(base + "/v2/scrape", {
              method: "POST",
              headers: {
                authorization: "Bearer " + token,
                "content-type": "application/json",
              },
              body: JSON.stringify({ url, formats: ["markdown", "links"] }),
              signal: AbortSignal.timeout(60000),
            });
            const { data, error } = await response.json();
            if (
              !response.ok ||
              !data ||
              data.blocked ||
              data.metadata.statusCode >= 400
            )
              throw Error(
                error ||
                  data?.warning ||
                  "HTTP " + (data?.metadata.statusCode ?? response.status),
              );
            if (data.warning) console.warn(url, data.warning);
            return {
              url: data.metadata.url,
              markdown: data.markdown,
              links: data.links ?? [],
              engine: data.metadata.engine,
            };
          },
        };
      }
      console.error(line);
    }
    throw Error("Firecrawl Local failed to start");
  } catch (error) {
    await close();
    throw error;
  } finally {
    clearTimeout(timer);
    stderr.resume();
  }
}

async function full(wait: number): Promise<Reader> {
  const { chromium } = await import("playwright@1.66.1");
  const { default: Turndown } = await import("turndown@7.2.5");
  const { gfm } = await import("turndown-plugin-gfm@1.0.2");
  const converter = new Turndown({
    headingStyle: "atx",
    codeBlockStyle: "fenced",
  }).use(gfm);
  const browser = await chromium.launch();
  return {
    close: () => browser.close(),
    async read(url) {
      const page = await browser.newPage();
      try {
        const response = await page.goto(url);
        if (!response?.ok())
          throw Error("Navigation failed, status " + response?.status());
        await Bun.sleep(wait);
        const { html, links } = await page.evaluate(() => {
          const links = Array.from(document.links, (a) => a.href);
          for (const a of document.links) a.href = a.href;
          for (const img of document.images) img.src = img.src;
          document
            .querySelectorAll("script,style,noscript,template,nav,footer,svg")
            .forEach((e) => e.remove());
          const content = ["main", "[role=main]", "article", "body"]
            .map((s) => document.querySelector(s))
            .find((e) => e?.textContent?.trim());
          return { html: content?.innerHTML ?? "", links };
        });
        return {
          url: page.url(),
          markdown: converter.turndown(html),
          links,
          engine: "playwright",
        };
      } finally {
        await page.close();
      }
    },
  };
}

function parseCount(value: string, min = 0) {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(+value) || +value < min)
    throw Error("Expected an integer >= " + min + ", got " + value);
  return +value;
}

async function main() {
  const { values: v, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      output: { type: "string", short: "o" },
      quiet: { type: "boolean", short: "q" },
      help: { type: "boolean", short: "h" },
      "max-depth": { type: "string", default: "6" },
      "max-pages": { type: "string", default: "500" },
      "url-pattern": { type: "string" },
      browser: { type: "string", default: "auto" },
      "wait-ms": { type: "string" },
    },
  });
  if (v.help) return console.log(usage);
  if (
    positionals.length !== 1 ||
    !["auto", "full", "always", "never"].includes(v.browser)
  )
    throw Error(usage);
  const start = new URL(positionals[0]);
  start.hash = "";
  if (
    !["http:", "https:"].includes(start.protocol) ||
    start.username ||
    start.password
  )
    throw Error("Expected an HTTP(S) URL without credentials");
  const prefix = start.pathname.replace(/\/+$/, "");
  const scope = (u: URL) =>
    u.origin === start.origin &&
    !u.username &&
    !u.password &&
    (u.pathname === prefix || u.pathname.startsWith(prefix + "/"));
  const clean = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, "_");
  const output =
    v.output ??
    join(
      "docs",
      clean(
        prefix.split("/").filter(Boolean).slice(-2).join("_") || start.host,
      ),
    );
  const depth = parseCount(v["max-depth"]),
    limit = parseCount(v["max-pages"], 1);
  // Match a URL as a single string so that * can cross path separators.
  const flatten = (s: string) => s.replaceAll("/", "\u0001");
  const glob = v["url-pattern"]
    ? new Bun.Glob(flatten(v["url-pattern"]))
    : null;
  const force = ["full", "always"].includes(v.browser);
  if (!force && v["wait-ms"] !== undefined)
    throw Error("--wait-ms requires --browser full");
  // Bun disables versioned auto-installs inside projects with node_modules.
  if (force && !process.execArgv.includes("-i")) {
    process.execve(
      process.execPath,
      [process.execPath, "-i", ...process.argv.slice(1)],
      process.env,
    );
  }
  const reader = force
    ? await full(parseCount(v["wait-ms"] ?? "1500"))
    : await firecrawl(v.browser);
  const queue = [{ url: start.href, level: 0 }],
    seen = new Set([start.href]),
    written = new Set<string>();
  let failures = 0;
  try {
    for (const { url, level } of queue) {
      try {
        const result = await reader.read(url);
        const final = new URL(result.url);
        if (!scope(final))
          throw Error("Redirect outside start path: " + final.href);
        if (level < depth)
          for (const link of result.links) {
            if (queue.length >= limit) break;
            if (!URL.canParse(link, final)) continue;
            const next = new URL(link, final);
            next.hash = "";
            if (
              !scope(next) ||
              seen.has(next.href) ||
              (glob && !glob.match(flatten(next.href)))
            )
              continue;
            seen.add(next.href);
            queue.push({ url: next.href, level: level + 1 });
          }
        if (!result.markdown?.trim()) throw Error("Empty Markdown");
        const path =
          new URL(url).pathname
            .slice(prefix.length)
            .split("/")
            .filter(Boolean)
            .map(clean)
            .join("/") || "index";
        const file = join(output, path + ".md");
        if (written.has(file)) continue;
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, result.markdown, "utf8");
        written.add(file);
        if (!v.quiet) console.log(result.engine, file);
      } catch (error) {
        failures++;
        console.error(url, String(error));
      }
    }
  } finally {
    await reader.close();
  }
  if (!v.quiet)
    console.log("Wrote", written.size, "files,", failures, "failed");
  if (failures) process.exitCode = 1;
}
main().catch((error) => {
  console.error(String(error));
  process.exitCode = 1;
});
