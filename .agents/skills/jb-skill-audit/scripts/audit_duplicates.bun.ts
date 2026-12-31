#!/usr/bin/env bun
import { writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { auditScope, compare, type Skill } from "./skill_inventory";

const stop = new Set(
  (
    "a an and any are as ask asks at be by can do does for from has have how if in into is it its " +
    "jb not of on only or other skill so such that the their them then this to use used user uses " +
    "using want wants what when whenever where which with without you your"
  ).split(" "),
);

function words(text: string) {
  return new Set(
    (text.toLowerCase().match(/[a-z0-9]{2,}/g) ?? []).filter((word) => !stop.has(word)),
  );
}

function jaccard(a: Set<string>, b: Set<string>) {
  const common = a.intersection(b).size;
  return common ? common / (a.size + b.size - common) : 0;
}

export function sameNameGroups(skills: Skill[]) {
  const groups = [];
  for (const [name, copies] of Map.groupBy(skills, (s) => s.name)) {
    if (copies.length < 2) continue;
    const state = copies.every((s) => s.treeHash === copies[0].treeHash)
      ? "identical"
      : copies.every((s) => s.text === copies[0].text)
        ? "same SKILL.md, other files differ"
        : "different content";
    const tools = copies.flatMap((s) => [...s.harnesses]);
    const collides_in = [...new Set(tools.filter((tool, i) => tools.indexOf(tool) !== i))].sort();
    groups.push({ name, state, collides_in, copies: copies.map((s) => s.directory) });
  }
  return groups.sort(
    (a, b) =>
      Number(!a.collides_in.length) - Number(!b.collides_in.length) ||
      compare(a.state, b.state) ||
      compare(a.name, b.name),
  );
}

// Half-even for exact ties, matching round(value, 2).
function rounded(value: number) {
  return value % 0.25 === 0.125 && Math.floor(value * 100) % 2 === 0
    ? Math.floor(value * 100) / 100
    : Number(value.toFixed(2));
}

export function similarPairs(skills: Skill[], minDescription: number, minBody: number) {
  const indexed = [...Map.groupBy(skills, (s) => s.name).values()].map(([s]) => ({
    skill: s,
    desc: words(s.description),
    body: words(s.body),
  }));
  const pairs: { names: string[]; description: number; body: number; directories: string[] }[] = [];
  for (const [i, left] of indexed.entries()) {
    for (const right of indexed.slice(i + 1)) {
      const description = jaccard(left.desc, right.desc);
      const body = jaccard(left.body, right.body);
      if (description >= minDescription || body >= minBody)
        pairs.push({
          names: [left.skill.name, right.skill.name],
          description: rounded(description),
          body: rounded(body),
          directories: [left.skill.directory, right.skill.directory],
        });
    }
  }
  const score = (pair: (typeof pairs)[number]) =>
    Math.max(pair.description / minDescription, pair.body / minBody);
  return pairs.sort((a, b) => score(b) - score(a));
}

if (import.meta.main) {
  const { skills, problems, home, json, numeric } = auditScope(
    `List copied and overlapping skills. Links to one directory count as one skill.

Read-only. Similarity is word overlap (Jaccard): a hint for which pairs to read,
not a verdict.`,
    {
      "min-description": { default: 0.25, positive: true, help: "description overlap to report" },
      "min-body": { default: 0.3, positive: true, help: "body overlap to report" },
    },
  );
  const groups = sameNameGroups(skills);
  const pairs = similarPairs(skills, numeric["min-description"], numeric["min-body"]);
  const links = skills.reduce((sum, s) => sum + s.paths.length - 1, 0);
  console.log(
    `${skills.length} skill directories, ${new Set(skills.map((s) => s.name)).size} names, ${links} extra links ignored`,
  );
  for (const problem of problems) console.log(problem);
  console.log(`\n## same name, separate copies (${groups.length})`);
  const roots = (group: (typeof groups)[number]) =>
    group.copies
      .map(dirname)
      .map((path) => (path.startsWith(home + "/") ? "~" + path.slice(home.length) : path));
  const batches = Map.groupBy(groups, (g) => JSON.stringify([g.state, g.collides_in, roots(g)]));
  for (const batch of batches.values()) {
    const first = batch[0];
    const where = first.collides_in.length
      ? "copies compete in " + first.collides_in.join(", ")
      : "one copy per harness";
    console.log(`${first.state}; ${where}: ${batch.map((g) => g.name).join(", ")}`);
    for (const root of roots(first)) console.log("  " + root);
  }
  console.log(`\n## similar, different names (${pairs.length})`);
  const decimal = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));
  for (const pair of pairs)
    console.log(
      `${pair.names.join(" <> ")}: description ${decimal(pair.description)}, body ${decimal(pair.body)}`,
    );
  if (json)
    writeFileSync(
      json,
      JSON.stringify({ problems, same_name: groups, similar: pairs }, null, 2) + "\n",
    );
}
