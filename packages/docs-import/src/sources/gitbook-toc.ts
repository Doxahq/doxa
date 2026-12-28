import { gitbookSlug, markdownToPlainText } from "../text";

/** One line of `SUMMARY.md`, or one file or folder when the repository has none. */
export type TocEntry =
  /** `## Heading`. */
  | { kind: "group"; title: string; slug: string }
  /** `***`: the entries after it belong to no group. */
  | { kind: "divider" }
  | {
      kind: "item";
      /** 0 for an entry directly in its group. */
      level: number;
      title: string;
      /** The shorter name that the sidebar shows. */
      navTitle: string;
      /** The link of the entry. An entry without a link only holds other entries. */
      target?: string;
    };

const MAX_LINES = 20_000;

export function parseToc(source: string): TocEntry[] {
  const entries: TocEntry[] = [];
  const indents: number[] = [];
  let seenItem = false;
  for (const line of source.split("\n").slice(0, MAX_LINES)) {
    const heading = /^(#{1,6})[ \t]+(\S.*)$/.exec(line);
    if (heading) {
      indents.length = 0;
      // The first `# Table of contents` is the title of the file.
      if (heading[1] === "#" && !seenItem) continue;
      const title = titleText(heading[2]!);
      const explicit = /<a\s[^<>]{0,500}?\bid="([^"]{1,300})"/.exec(heading[2]!)?.[1];
      entries.push({ kind: "group", title: title || "Pages", slug: gitbookSlug(explicit ?? title) });
      continue;
    }
    if (/^\s{0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(line)) {
      indents.length = 0;
      entries.push({ kind: "divider" });
      continue;
    }
    const item = /^([ \t]*)(?:[*+-]|\d{1,4}[.)])[ \t]+(\S.*)$/.exec(line);
    if (!item) continue;
    seenItem = true;
    const indent = item[1]!.replace(/\t/g, "    ").length;
    while (indents.length > 0 && indents.at(-1)! >= indent) indents.pop();
    const level = indents.length;
    indents.push(indent);
    const link = readLink(item[2]!);
    const title = titleText(link?.label ?? item[2]!);
    if (!title && !link) continue;
    entries.push({
      kind: "item",
      level,
      title: title || "Untitled",
      navTitle: (link?.title && titleText(link.title)) || title || "Untitled",
      ...(link?.target ? { target: link.target } : {}),
    });
  }
  return entries;
}

/** An icon in a title is `<i class="fa-star">:star:</i>`: its text is not part of the title. */
function titleText(markdown: string): string {
  return markdownToPlainText(markdown.replace(/<i\s[^<>]{0,300}>[^<]{0,100}<\/i>/g, ""));
}

/** Reads `[label](target "title")`. A label can hold escaped brackets, and a target can hold parentheses. */
function readLink(source: string): { label: string; target: string; title?: string } | null {
  if (!source.startsWith("[")) return null;
  const labelEnd = closingIndex(source, 0, "[", "]");
  if (labelEnd < 0 || source[labelEnd + 1] !== "(") return null;
  const end = closingIndex(source, labelEnd + 1, "(", ")");
  if (end < 0) return null;
  const inner = source.slice(labelEnd + 2, end).trim();
  const quoted = /\s+(?:"([^"]*)"|'([^']*)')$/.exec(inner);
  const target = (quoted ? inner.slice(0, quoted.index) : inner).trim().replace(/^<(.*)>$/, "$1").replace(/\\([!-/:-@[-`{-~])/g, "$1");
  const title = quoted?.[1] ?? quoted?.[2];
  return { label: source.slice(1, labelEnd), target, ...(title ? { title } : {}) };
}

function closingIndex(source: string, start: number, open: string, close: string): number {
  let depth = 0;
  let quoted = false;
  for (let index = start; index < source.length; index += 1) {
    const char = source[index];
    if (char === "\\") index += 1;
    else if (open === "(" && char === '"') quoted = !quoted;
    else if (quoted) continue;
    else if (char === open) depth += 1;
    else if (char === close) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}
