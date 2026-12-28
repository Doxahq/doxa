/** One entry of an `llms.txt` list: `- [Title](https://site/page.md): description`. */
export interface LlmsEntry {
  /** The label as the index writes it, in Markdown. */
  title: string;
  /** Absolute http(s) address. */
  url: string;
  description?: string;
  /** True when the entry links to another `llms.txt`: a group of the table of contents, or another part of the site. */
  isIndex: boolean;
  children: LlmsEntry[];
}

/** The entries below one `##` or `###` heading. GitBook puts each section of a site under its own heading. */
export interface LlmsSection {
  heading: string | null;
  entries: LlmsEntry[];
}

export interface LlmsIndex {
  /** The `# Title` of the index: the name of the site or of the part. */
  title: string | null;
  /** True for the index of one part of a site. It names the index of the whole site. */
  isPartial: boolean;
  sections: LlmsSection[];
  /** True when a bound cut the index. */
  truncated: boolean;
}

/** The index is untrusted text, so every count has a bound. */
export const LLMS_INDEX_LIMITS = {
  maxCharacters: 4_000_000,
  maxLines: 50_000,
  maxDepth: 12,
  maxEntries: 20_000,
  maxLabel: 1_000,
  maxUrl: 2_000,
} as const;

const ITEM = /^([ \t]*)[-*+][ \t]+(\S.*)$/;
const FENCE = /^[ \t]*(`{3,}|~{3,})/;

/** Reads an `llms.txt` file. Relative addresses resolve against `indexUrl`; other schemes than http(s) are dropped. */
export function parseLlmsIndex(source: string, indexUrl: string): LlmsIndex {
  const index: LlmsIndex = { title: null, isPartial: false, sections: [], truncated: source.length > LLMS_INDEX_LIMITS.maxCharacters };
  const lines = source.slice(0, LLMS_INDEX_LIMITS.maxCharacters).replace(/\r\n?/g, "\n").split("\n");
  if (lines.length > LLMS_INDEX_LIMITS.maxLines) index.truncated = true;
  let section: LlmsSection = { heading: null, entries: [] };
  index.sections.push(section);
  // Each open item with its indent. A dropped item stays on the stack as null, so its children are dropped too.
  const stack: { indent: number; entry: LlmsEntry | null }[] = [];
  let entryCount = 0;
  let fence: string | null = null;

  for (const line of lines.slice(0, LLMS_INDEX_LIMITS.maxLines)) {
    const fenceMatch = FENCE.exec(line);
    if (fence !== null) {
      if (fenceMatch && fenceMatch[1]![0] === fence[0] && fenceMatch[1]!.length >= fence.length) fence = null;
      continue;
    }
    if (fenceMatch) {
      fence = fenceMatch[1]!;
      continue;
    }
    const heading = /^(#{1,3})[ \t]+(\S.*?)[ \t]*$/.exec(line);
    if (heading) {
      stack.length = 0;
      if (heading[1] === "#") {
        index.title ??= heading[2]!;
        continue;
      }
      section = { heading: heading[2]!, entries: [] };
      index.sections.push(section);
      continue;
    }
    if (/^>[ \t]*This index lists part of the site\b/.test(line)) {
      index.isPartial = true;
      continue;
    }
    const item = ITEM.exec(line);
    if (!item) continue;
    const indent = item[1]!.replace(/\t/g, "    ").length;
    while (stack.length > 0 && stack.at(-1)!.indent >= indent) stack.pop();
    if (stack.length >= LLMS_INDEX_LIMITS.maxDepth || entryCount >= LLMS_INDEX_LIMITS.maxEntries) {
      index.truncated = true;
      continue;
    }
    const parent = stack.at(-1);
    const entry = parent?.entry === null ? null : readEntry(item[2]!, indexUrl);
    stack.push({ indent, entry });
    if (entry === null) continue;
    entryCount += 1;
    (parent?.entry?.children ?? section.entries).push(entry);
  }
  index.sections = index.sections.filter((part) => part.entries.length > 0);
  return index;
}

function readEntry(text: string, indexUrl: string): LlmsEntry | null {
  const link = readLink(text);
  if (!link) return null;
  const url = absoluteUrl(link.target, indexUrl);
  if (!url) return null;
  const description = /^:[ \t]*(\S.*?)[ \t]*$/.exec(text.slice(link.end))?.[1];
  return {
    title: link.label.trim(),
    url: url.href,
    ...(description ? { description } : {}),
    isIndex: /\/llms\.txt$/i.test(url.pathname),
    children: [],
  };
}

/** Reads `[label](target)` at the start. The label can hold escaped and nested brackets. */
function readLink(text: string): { label: string; target: string; end: number } | null {
  if (!text.startsWith("[")) return null;
  let depth = 0;
  let labelEnd = -1;
  for (let at = 0; at < Math.min(text.length, LLMS_INDEX_LIMITS.maxLabel + 2); at += 1) {
    const char = text[at];
    if (char === "\\") at += 1;
    else if (char === "[") depth += 1;
    else if (char === "]" && --depth === 0) {
      labelEnd = at;
      break;
    }
  }
  if (labelEnd < 0 || text[labelEnd + 1] !== "(") return null;
  const target = /^\(<?([^\s<>()]{1,2000}(?:\([^\s()]{0,200}\)[^\s<>()]{0,200})?)>?\)/.exec(text.slice(labelEnd + 1));
  if (!target) return null;
  return { label: text.slice(1, labelEnd), target: target[1]!, end: labelEnd + 1 + target[0].length };
}

function absoluteUrl(target: string, base: string): URL | null {
  if (target.length > LLMS_INDEX_LIMITS.maxUrl) return null;
  try {
    const url = new URL(target, base);
    return url.protocol === "https:" || url.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}
