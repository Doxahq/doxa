import { slugifyHeading } from "@doxahq/docs-engine";

/** Headings longer than this are not section targets: it bounds the work on one line. */
const MAX_HEADING_CHARS = 300;
/** Linear on any input: no lazy group next to optional spaces (a regex DoS). */
const HEADING = /^(#{1,6})[ \t]+(.*)$/;
const FENCE = /^(`{3,}|~{3,})/;

/**
 * The page body without its frontmatter. A line scan, linear on any input: a
 * regex with a lazy group after optional spaces is quadratic on a page with a
 * long whitespace run and no closing `---`.
 */
export function pageBody(content: string): string {
  const firstBreak = content.indexOf("\n");
  if (firstBreak < 0 || content.slice(0, firstBreak).trimEnd() !== "---") return content;
  let lineStart = firstBreak + 1;
  while (lineStart <= content.length) {
    const lineEnd = content.indexOf("\n", lineStart);
    const end = lineEnd < 0 ? content.length : lineEnd;
    if (content.slice(lineStart, end).trimEnd() === "---") return lineEnd < 0 ? "" : content.slice(lineEnd + 1);
    if (lineEnd < 0) return content;
    lineStart = lineEnd + 1;
  }
  return content;
}

/**
 * The part of a page under the heading with this anchor, up to the next
 * heading of the same or a higher level. Headings inside code blocks do not
 * count. Null when no heading has the anchor.
 */
export function pageSection(content: string, anchor: string): string | null {
  const lines = pageBody(content).split(/\r?\n/);
  let fence: string | null = null;
  let start = -1;
  let level = 0;

  for (const [index, line] of lines.entries()) {
    const trimmed = line.trim();
    const fenceMatch = FENCE.exec(trimmed);
    if (fenceMatch) {
      const marker = fenceMatch[1]![0]!;
      fence = fence === marker ? null : marker;
      continue;
    }
    if (fence !== null) continue;

    const heading = trimmed.length <= MAX_HEADING_CHARS ? HEADING.exec(trimmed) : null;
    if (!heading) continue;
    const headingLevel = heading[1]!.length;
    if (start >= 0 && headingLevel <= level) return lines.slice(start, index).join("\n").trim();
    if (start < 0 && slugifyHeading(stripInlineMarkdown(headingText(heading[2]!))) === anchor) {
      start = index;
      level = headingLevel;
    }
  }
  return start >= 0 ? lines.slice(start).join("\n").trim() : null;
}

/** Cuts text to `maxChars` and says that it did. */
export function limitText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n\n[The page continues. Read one section with the section argument.]`;
}

/** The heading text without a closing run of `#` and spaces, as Markdown allows. */
function headingText(value: string): string {
  let end = value.length;
  while (end > 0 && (value[end - 1] === "#" || value[end - 1] === " " || value[end - 1] === "\t")) end -= 1;
  return value.slice(0, end);
}

function stripInlineMarkdown(value: string): string {
  return value
    .replace(/<[^>]+>/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/[`*_~>#]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
