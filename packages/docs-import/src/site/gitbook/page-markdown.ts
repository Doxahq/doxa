import { stringify } from "yaml";

import { splitFences } from "../../markdown/scan";
import { cleanSource } from "../../text";
import { rewritePageUrls, type PageUrlContext } from "./page-urls";

export interface GitbookPageContext extends PageUrlContext {
  /** The description that `llms.txt` gives for the page. */
  description?: string;
}

/** GitBook cuts the description in `llms.txt`. A description this long can be the start of the page's own. */
const CUT_DESCRIPTION_LENGTH = 190;
const MAX_DESCRIPTION_LINES = 20;

/**
 * Turns the `.md` copy of a live GitBook page into the file that a GitBook
 * repository has for it. Only the parts that GitBook adds to the copy are
 * dropped; the text of the author stays as it is.
 */
export function toRepositoryPage(source: string, context: GitbookPageContext): string {
  const text = withoutAgentInstructions(withoutIndexNote(cleanSource(source)), context.pageUrl);
  const { frontmatter, body } = splitDescription(text, context.description);
  return `${frontmatter}${rewritePageUrls(body, context)}`;
}

/** The copy starts with `> For the complete documentation index, see [llms.txt](…)`. */
export function withoutIndexNote(text: string): string {
  const note = /^(?:[ \t]*\n)*> For the complete documentation index, see \[llms\.txt\]\([^)\n]{1,2000}\)[^\n]*\n(?:>[^\n]*\n)*(?:[ \t]*\n)*/.exec(text);
  return note ? text.slice(note[0].length) : text;
}

/**
 * The copy can end with `# Agent Instructions`, which tells agents how to
 * query the site. It is GitBook's when it says so, or when it gives the query
 * address of this page. An author's own heading of that name stays.
 */
export function withoutAgentInstructions(text: string, pageUrl: URL): string {
  const part = /\n(?:[ \t]*\n)*(?:---[ \t]*\n(?:[ \t]*\n)*)?# Agent Instructions[ \t]*\n/g;
  let cut: number | null = null;
  let offset = 0;
  for (const span of splitFences(text)) {
    if (!span.code) {
      for (const match of span.text.matchAll(part)) {
        const rest = text.slice(offset + match.index + match[0].length);
        if (isGitbookAgentPart(rest, pageUrl)) cut = offset + match.index;
      }
    }
    offset += span.text.length;
  }
  return cut === null ? text : `${text.slice(0, cut).replace(/\s+$/, "")}\n`;
}

function isGitbookAgentPart(rest: string, pageUrl: URL): boolean {
  const queryUrl = `GET ${pageUrl.origin}${pageUrl.pathname}?ask=`;
  return /^This documentation is published with GitBook\b/.test(rest) || rest.includes(queryUrl);
}

/**
 * GitBook writes the description as the first paragraph under the title. A
 * repository keeps it in the frontmatter, so it moves there when it is the
 * description of `llms.txt`. Without one, the paragraph is text of the page.
 */
function splitDescription(text: string, description: string | undefined): { frontmatter: string; body: string } {
  const lines = text.split("\n");
  if (!description || !/^# \S/.test(lines[0] ?? "")) return { frontmatter: "", body: text };
  let first = 1;
  while (first < lines.length && !lines[first]!.trim()) first += 1;
  let end = first;
  while (end < lines.length && end - first < MAX_DESCRIPTION_LINES && lines[end]!.trim()) end += 1;
  const paragraph = lines.slice(first, end).join("\n");
  if (first === 1 || !paragraph || !isDescription(paragraph, description)) return { frontmatter: "", body: text };
  while (end < lines.length && !lines[end]!.trim()) end += 1;
  const rest = lines.slice(end).join("\n");
  const yaml = stringify({ description: plain(paragraph) }, { lineWidth: 0 });
  return { frontmatter: `---\n${yaml}---\n\n`, body: rest ? `${lines[0]}\n\n${rest}` : `${lines[0]}\n` };
}

function isDescription(paragraph: string, description: string): boolean {
  const own = plain(paragraph);
  const listed = plain(description);
  if (!listed) return false;
  return own === listed || (listed.length >= CUT_DESCRIPTION_LENGTH && own.startsWith(listed));
}

/** The text without Markdown escapes, on one line. */
function plain(markdown: string): string {
  return markdown.replace(/\\([!-/:-@[-`{-~])/g, "$1").replace(/\s+/g, " ").trim();
}
