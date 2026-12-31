import { parseArgs } from "node:util";
import { expand } from "./session_files.ts";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, relative, resolve } from "node:path";

type Root = [string, string[]];
const shared: Root[] = [
  [".agents/skills", ["codex", "pi", "opencode"]],
  [".claude/skills", ["claude", "opencode"]],
  [".codex/skills", ["codex"]],
];
const globalRoots: Root[] = [
  ...shared,
  [".codex/skills/.system", ["codex"]],
  [".pi/agent/skills", ["pi"]],
  [".config/opencode/skills", ["opencode"]],
];
const repoRoots: Root[] = [...shared, [".pi/skills", ["pi"]], [".opencode/skills", ["opencode"]]];
const ignored = new Set([".git", ".DS_Store", "__pycache__", "node_modules"]);

export interface Skill {
  name: string;
  directory: string;
  description: string;
  manualOnly: boolean;
  body: string;
  text: string;
  treeHash: string;
  installedAt: number;
  aliases: Set<string>;
  paths: string[];
  harnesses: Set<string>;
}

export function scopeRoots(
  home: string,
  noGlobal = false,
  repos: string[] = [],
  extra: string[] = [],
) {
  const roots: Root[] = [];
  if (!noGlobal) for (const [path, tools] of globalRoots) roots.push([join(home, path), tools]);
  for (const repo of repos) {
    for (const [path, tools] of repoRoots) roots.push([resolve(expand(repo), path), tools]);
  }
  for (const root of extra) roots.push([expand(root), []]);
  return roots;
}

export function readFrontmatter(text: string) {
  const fields: Record<string, string> = Object.create(null);
  const match = /^\uFEFF?---\s*\n(.*?)\n---[^\S\n]*(?:\n|$)/s.exec(text);
  if (!match) return { fields, body: text };
  let key = "";
  for (const line of match[1].split("\n")) {
    const top = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (top) {
      key = top[1];
      const value = top[2].trim();
      fields[key] = /^[>|][+-]?\d*$/.test(value) ? "" : value;
    } else if (key && /^\s/.test(line)) {
      fields[key] = (fields[key] + " " + line.trim()).trim();
    }
  }
  for (const [name, value] of Object.entries(fields)) {
    if (/^(["']).*\1$/.test(value)) fields[name] = value.slice(1, -1);
  }
  return { fields, body: text.slice(match[0].length) };
}

// Python sorts by Unicode code point, including supplementary characters.
export function compare(a: string, b: string) {
  return Buffer.compare(Buffer.from(a), Buffer.from(b));
}

function treeHash(root: string) {
  const hash = createHash("sha256");
  function visit(dir: string, parents: string[]) {
    const real = realpathSync(dir);
    if (parents.includes(real)) return;
    for (const name of readdirSync(dir).sort(compare)) {
      if (ignored.has(name)) continue;
      const path = join(dir, name);
      const stat = statSync(path, { throwIfNoEntry: false });
      if (stat?.isDirectory()) {
        visit(path, [...parents, real]);
      } else {
        const content = stat?.isFile()
          ? createHash("sha256").update(readFileSync(path)).digest("hex")
          : "unreadable";
        hash.update(relative(root, path) + "\0" + content + "\n");
      }
    }
  }
  visit(root, []);
  return hash.digest("hex");
}

export function discover(roots: Root[]) {
  const skills = new Map<string, Skill>();
  const problems: string[] = [];
  for (const [root, tools] of roots) {
    if (!statSync(root, { throwIfNoEntry: false })?.isDirectory()) continue;
    for (const file of readdirSync(root, { withFileTypes: true }).sort((a, b) =>
      compare(a.name, b.name),
    )) {
      if (file.name.startsWith(".")) continue;
      const path = join(root, file.name);
      if (file.isSymbolicLink() && !existsSync(path)) {
        problems.push("broken link: " + path);
        continue;
      }
      if (!file.isDirectory() && !file.isSymbolicLink()) continue;
      const md = join(path, "SKILL.md");
      if (!statSync(md, { throwIfNoEntry: false })?.isFile()) continue;
      const directory = realpathSync(path);
      let skill = skills.get(directory);
      if (!skill) {
        const text = readFileSync(md, "utf8").replace(/\r\n?/g, "\n");
        const { fields, body } = readFrontmatter(text);
        const stat = statSync(directory);
        skill = {
          name: fields.name || file.name,
          directory,
          body,
          text,
          description: fields.description ?? "",
          manualOnly: fields["disable-model-invocation"]?.toLowerCase() === "true",
          treeHash: treeHash(directory),
          installedAt: process.platform === "linux" ? stat.mtimeMs : stat.birthtimeMs,
          aliases: new Set(),
          paths: [],
          harnesses: new Set(),
        };
        skills.set(directory, skill);
      }
      skill.aliases.add(skill.name).add(file.name).add(basename(directory));
      if (!skill.paths.includes(path)) skill.paths.push(path);
      for (const tool of tools) skill.harnesses.add(tool);
    }
  }
  return {
    skills: [...skills.values()].sort(
      (a, b) => compare(a.name, b.name) || compare(a.directory, b.directory),
    ),
    problems,
  };
}

type NumericOption = { default: number; help: string; positive?: boolean };

export function auditScope(description: string, options: Record<string, NumericOption>) {
  const script = basename(process.argv[1]);
  const usage =
    "usage: " +
    script +
    " [-h] " +
    Object.keys(options)
      .map((name) => "[--" + name + " " + name.replaceAll("-", "_").toUpperCase() + "]")
      .join(" ") +
    " [--json JSON] [--home HOME] [--no-global] [--repo REPO] [--root ROOT]";
  function fail(message: string): never {
    console.error(usage + "\n" + script + ": error: " + message);
    process.exit(2);
  }
  const numbers = Object.fromEntries(
    Object.keys(options).map((key) => [key, { type: "string" as const }]),
  );
  const parse = () =>
    parseArgs({
      options: {
        ...numbers,
        help: { type: "boolean", short: "h" },
        json: { type: "string" },
        home: { type: "string", default: homedir() },
        "no-global": { type: "boolean" },
        repo: { type: "string", multiple: true },
        root: { type: "string", multiple: true },
      },
      // parseArgs otherwise rejects negative numeric arguments.
      args: process.argv.slice(2).reduce<string[]>((args, arg) => {
        const previous = args.at(-1);
        if (
          previous?.startsWith("--") &&
          Object.hasOwn(options, previous.slice(2)) &&
          /^-([0-9]|\.)/.test(arg)
        ) {
          args[args.length - 1] += "=" + arg;
        } else args.push(arg);
        return args;
      }, []),
    }).values;
  let values: ReturnType<typeof parse>;
  try {
    values = parse();
  } catch (error) {
    return fail((error as Error).message);
  }
  if (values.help) {
    console.log(usage + "\n\n" + description + "\n\noptions:");
    console.log("  -h, --help         show this help message and exit");
    for (const [name, option] of Object.entries(options))
      console.log(
        "  --" + name + " " + name.toUpperCase().replaceAll("-", "_") + "  " + option.help,
      );
    console.log(`  --json JSON        also write the full result to this file
  --home HOME        home directory to inspect
  --no-global        skip the global skill directories
  --repo REPO        also include this repository's project skills (repeatable)
  --root ROOT        also include a directory of skill folders (repeatable)`);
    process.exit(0);
  }
  const numeric: Record<string, number> = {};
  const raw: Record<string, unknown> = values;
  for (const [name, option] of Object.entries(options)) {
    const value = typeof raw[name] === "string" ? raw[name].trim() : String(option.default);
    const number = Number(value);
    const prefix = "argument --" + name + ": ";
    if (option.positive) {
      if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(value))
        fail(prefix + "invalid positive value: '" + value + "'");
      if (!(number > 0)) fail(prefix + "must be greater than 0");
    } else if (!/^[+-]?\d+$/.test(value)) fail(prefix + "invalid int value: '" + value + "'");
    numeric[name] = number;
  }
  const home = values.home ?? homedir();
  const inventory = discover(scopeRoots(home, values["no-global"], values.repo, values.root));
  if (!inventory.skills.length) {
    console.error("error: no installed skills found in this scope");
    process.exit(1);
  }
  return {
    ...inventory,
    home,
    cwd: values.repo?.length ? expand(values.repo[0]) : home,
    json: values.json,
    numeric,
  };
}
