import { afterAll, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = await mkdtemp(join(tmpdir(), "scraper-"));
const requests: string[] = [];
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(req) {
    const path = new URL(req.url).pathname;
    requests.push(path);
    if (path === "/error") return new Response("missing", { status: 404 });
    const html =
      path === "/docs/"
        ? `<nav><a href="api/one">One</a><a href="api/one#again">Again</a><a href="extra">Extra</a><a href="/docs-old">Old</a></nav>
  <article>Getting started with a documented API. Follow the examples below.</article>
  <script>setTimeout(()=>document.querySelector("article").insertAdjacentHTML("beforeend",'<a href="api/late">Hydrated</a>'),950)</script>`
        : path === "/app"
          ? '<div id="app"></div><script>document.querySelector("#app").textContent="Rendered"</script>'
          : '<main><h1>Example</h1><pre><code>sample()</code></pre><a href="/docs/api/deep">Deep</a></main>';
    return new Response("<html><body>" + html + "</body></html>", {
      headers: { "content-type": "text/html" },
    });
  },
});
afterAll(async () => {
  server.stop(true);
  await rm(dir, { recursive: true, force: true });
});
async function run(path: string, ...args: string[]) {
  requests.length = 0;
  const out = await mkdtemp(join(dir, "out-"));
  const proc = Bun.spawn(
    [
      process.execPath,
      join(
        import.meta.dir,
        "../skills/jb-active/jb-docs-scraper/references/scrape-docs.bun.ts",
      ),
      server.url.href + path,
      "-o",
      out,
      ...args,
    ],
    {
      env: { ...process.env, FIRECRAWL_LOCAL_ALLOW_PRIVATE: "true" },
      stderr: "pipe",
      stdout: "pipe",
    },
  );
  const [exit, stdout, stderr] = await Promise.all([
    proc.exited,
    proc.stdout.text(),
    proc.stderr.text(),
  ]);
  return {
    exit,
    stdout,
    stderr,
    files: Array.from(new Bun.Glob("**/*.md").scanSync(out)).sort(),
    index: Bun.file(join(out, "index.md")),
  };
}

test("HTTP only follows matching links in breadth-first order", async () => {
  const r = await run(
    "docs/",
    "--browser",
    "never",
    "--url-pattern",
    "*docs/api/*",
    "-q",
  );
  expect(r.stderr).toBe("");
  expect(r.exit).toBe(0);
  expect(r.stdout).toBe("");
  expect(requests).toEqual(["/docs/", "/docs/api/one", "/docs/api/deep"]);
  expect(r.files).toEqual(["api/deep.md", "api/one.md", "index.md"]);
});
test("auto renders an empty app", async () => {
  const r = await run("app");
  expect(r.exit).toBe(0);
  expect(r.stdout).toContain("local-browser");
  expect(await r.index.text()).toContain("Rendered");
}, 15000);
test("full captures delayed content without main and respects depth", async () => {
  const r = await run("docs/", "--browser", "full", "--max-depth", "1");
  expect(r.stderr).toBe("");
  expect(r.exit).toBe(0);
  expect(await r.index.text()).toContain("Hydrated");
  expect(r.files).toEqual([
    "api/late.md",
    "api/one.md",
    "extra.md",
    "index.md",
  ]);
}, 20000);
test("page budget includes seed", async () => {
  const r = await run("docs/", "--browser", "never", "--max-pages", "2");
  expect(r.files).toEqual(["api/one.md", "index.md"]);
  expect(requests.length).toBe(2);
});
test("HTTP failure does not produce a document", async () => {
  const r = await run("error");
  expect(r.exit).toBe(1);
  expect(r.files).toEqual([]);
});

test("always skips Firecrawl and honors zero depth", async () => {
  const r = await run(
    "docs/",
    "--browser",
    "always",
    "--max-depth",
    "0",
    "--wait-ms",
    "0",
  );
  expect(r.exit).toBe(0);
  expect(r.stdout).toContain("playwright");
  expect(r.files).toEqual(["index.md"]);
}, 10000);
test("rejects a browser-only option in auto mode before fetching", async () => {
  const r = await run("docs/", "--wait-ms", "1");
  expect(r.exit).toBe(1);
  expect(requests).toEqual([]);
});
