import { splitFences } from "./markdown/scan";
import { readSourceDocument } from "./frontmatter";
import { cleanSource, markdownToPlainText, readString } from "./text";

/** A page far over the size limit is cut anyway, so its rest is not even read. */
const MAX_SOURCE_CHARACTERS = 2_000_000;

export interface PageSource {
  data: Record<string, unknown>;
  body: string;
  /** The first level 1 heading. It is not in `body`. */
  heading?: string;
}

export function readPageSource(source: string, options: { keepHeading?: (heading: string, title: string) => boolean } = {}): PageSource {
  const { data, body } = readSourceDocument(cleanSource(source.slice(0, MAX_SOURCE_CHARACTERS)));
  const title = readString(data.title);
  const found = takeFirstHeading(body);
  if (!found || (title && options.keepHeading?.(found.heading, title))) return { data, body };
  return { data, body: found.body, heading: found.heading };
}

function takeFirstHeading(body: string): { heading: string; body: string } | null {
  let offset = 0;
  for (const span of splitFences(body)) {
    if (!span.code) {
      const match = /^ {0,3}#[ \t]+(\S.*)$|^<h1[^<>]{0,300}>([\s\S]{1,500}?)<\/h1>|^(?![ \t]*(?:[>*+#|-]|\d+\.|$))(.{1,300})\n=+[ \t]*$/m.exec(span.text);
      if (match) {
        const heading = markdownToPlainText((match[1] ?? match[2] ?? match[3])!.replace(/\s\{#[\w:.-]+\}\s*$/, "").replace(/\s#+\s*$/, ""));
        const start = offset + match.index;
        return heading ? { heading, body: body.slice(0, start) + body.slice(start + match[0].length) } : null;
      }
    }
    offset += span.text.length;
  }
  return null;
}

/** Keywords from the frontmatter: a list, or one line with commas. */
export function readKeywords(value: unknown): string[] | undefined {
  const list = Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [];
  const keywords = list.flatMap((entry) => readString(entry) ?? []).filter((entry) => entry.length <= 80);
  return keywords.length > 0 ? keywords.slice(0, 20) : undefined;
}
