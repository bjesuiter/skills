import { createHash } from "node:crypto";

// Preserve whole files, then hunks, then lines when possible. A single
// oversized line must still make progress without splitting a surrogate pair.
export function splitText(value: string, limit: number, patch = false) {
  const pages: string[] = [];
  let start = 0;
  while (value.length - start > limit) {
    let end = start + limit;
    if (/[\uD800-\uDBFF]/.test(value[end - 1])) end--;
    const markers = patch ? ["\ndiff --git ", "\n@@ ", "\n"] : ["\n"];
    const window = value.slice(start, end);
    for (const marker of markers) {
      const boundary = window.lastIndexOf(marker);
      if (boundary >= limit / 2) {
        end = start + boundary + 1;
        break;
      }
    }
    pages.push(value.slice(start, end));
    start = end;
  }
  pages.push(value.slice(start));
  return pages;
}

export function selectPage(sections: string[][], identity: string, cursor?: string) {
  const total = sections.reduce((n, section) => Math.max(n, section.length), 1);
  if (total === 1 && cursor === undefined) return { index: 0, total };
  const hash = createHash("sha256").update(identity);
  for (const section of sections) {
    hash.update("[" + section.length + "]");
    for (const text of section) hash.update(text.length + ":").update(text);
  }
  const id = hash.digest("hex");
  const index = cursor === undefined ? 0 : Number(cursor.split(".")[0]) - 1;
  if (
    cursor !== undefined &&
    (!Number.isInteger(index) || index < 1 || index >= total || cursor !== `${index + 1}.${id}`)
  )
    throw Error("invalid continuation or review input changed. Restart the review.");
  const next = index + 1 < total ? `${index + 2}.${id}` : undefined;
  return { index, total, next };
}
