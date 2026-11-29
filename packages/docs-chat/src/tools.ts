import { defineTool, type ToolSpec } from "@doxahq/agent/core";
import { DOCS_CHAT_LIMITS } from "@doxahq/contracts/docs-chat";
import { z } from "zod";

import { slugifyHeading } from "@doxahq/docs-engine";

import { headingsByAnchor, readAnchor } from "./anchors";
import {
  checkSubmittedAnswer,
  citationTarget,
  SUBMIT_ANSWER_TOOL,
  submitAnswerInputSchema,
  type AcceptedAnswer,
  type DocsAnswerCitation,
} from "./answer";
import type { DocsChatContent, DocsChatPage, DocsChatSearchHit } from "./content";
import type { DocsChatEvidence } from "./evidence";
import { normalizePagePath } from "./page-path";
import { limitText, pageBody, pageSection } from "./page-text";
import { formatSearchHits } from "./prompt";
import { UNTRUSTED_TAGS, wrapUntrusted } from "./untrusted";

export const SEARCH_DOCS_TOOL = "search_docs";
export const READ_PAGE_TOOL = "read_page";

export interface DocsChatToolContext {
  content: DocsChatContent;
  evidence: DocsChatEvidence;
  signal: AbortSignal;
  /** The text of the answer when the docs do not cover the question. */
  noAnswerText: () => string;
  /** Called once with the first answer that passes the check. */
  onAccepted: (answer: AcceptedAnswer) => void;
  /** Every search hit, so a no-answer reply can list pages that may help. */
  onHits: (hits: readonly DocsChatSearchHit[]) => void;
}

/**
 * The tools of the docs chat. Each result starts with one summary line, which
 * is all that the reader's panel shows: a fixed text with a count, never text
 * from the model or a page. The lines after it are for the model.
 */
export function createDocsChatTools(context: DocsChatToolContext): ToolSpec[] {
  return [searchDocsTool(context), readPageTool(context), submitAnswerTool(context)];
}

/** The line that the reader's panel shows for a tool result. */
export function toolResultSummary(output: string): string {
  return output.split("\n", 1)[0] ?? "";
}

/** Runs one search and records its hits as evidence. */
export async function searchForEvidence(
  context: Pick<DocsChatToolContext, "content" | "evidence" | "signal" | "onHits">,
  query: string,
  limit: number,
): Promise<DocsChatSearchHit[]> {
  const hits = await context.content.search(query, limit, context.signal);
  for (const hit of hits) context.evidence.add(hit.href, hit.title);
  context.onHits(hits);
  return hits;
}

function searchDocsTool(context: DocsChatToolContext): ToolSpec {
  return defineTool({
    name: SEARCH_DOCS_TOOL,
    description:
      "Keyword search over this docs site (titles, headings, text and code samples). Returns pages with the matching line and its heading anchor.",
    parameters: z.object({
      query: z.string().trim().min(2).max(200).describe("A few keywords in the words that the docs likely use."),
    }),
    async execute({ query }) {
      try {
        const hits = await searchForEvidence(context, query, DOCS_CHAT_LIMITS.searchResults);
        // The summary is shown to the reader: no model-written text in it.
        const summary = hits.length === 0 ? "No pages found" : `Found ${hits.length} pages`;
        return `${summary}\n${wrapUntrusted(UNTRUSTED_TAGS.docs, formatSearchHits(hits), "search")}`;
      } catch {
        return `Error: search is not available. Answer from the results that you have.`;
      }
    },
  });
}

function readPageTool(context: DocsChatToolContext): ToolSpec {
  return defineTool({
    name: READ_PAGE_TOOL,
    description: "Read one page of this docs site by its path. Pass section with a heading anchor to read only that part.",
    parameters: z.object({
      href: z.string().trim().min(1).max(512).describe("The page path, for example /guides/install."),
      section: z.string().trim().min(1).max(900).optional().describe("A heading anchor from the search results."),
    }),
    async execute({ href, section }) {
      const path = normalizePagePath(href.split("#", 1)[0] ?? "");
      if (!path) return `Error: ${href} is not a page path. Use a path such as /guides/install.`;
      const page = await context.content.readPage(path, context.signal).catch(() => null);
      if (!page) return `Error: there is no page at ${path}. Use a path from the search results or the page list.`;
      context.evidence.addPage(page);

      const text = (section ? sectionText(page, section) : null) ?? pageBody(page.content);
      // The title is page text: it stays inside the data block, not in the summary line.
      return `Read 1 page\n${wrapUntrusted(UNTRUSTED_TAGS.docs, `# ${page.title}\n\n${limitText(text, DOCS_CHAT_LIMITS.pageChars)}`, page.href)}`;
    },
  });
}

function submitAnswerTool(context: DocsChatToolContext): ToolSpec {
  return defineTool({
    name: SUBMIT_ANSWER_TOOL,
    description: "Submit the final answer for the server check. Always use it instead of writing the answer as text.",
    parameters: submitAnswerInputSchema,
    async execute(input) {
      if (input.scope !== "unsupported") await readCitedPages(context, input.citations);
      const check = checkSubmittedAnswer(input, context.evidence, context.noAnswerText());
      if (!check.ok) return `Error: ${check.message} Call ${SUBMIT_ANSWER_TOOL} again.`;
      context.onAccepted(check.answer);
      return "Accepted. Stop now.";
    },
  });
}

/**
 * The part of a page under the heading that `section` names, by its id on the
 * rendered page or by its search anchor. `pageSection` finds headings by the
 * search anchor. Null when the page has no such heading.
 */
function sectionText(page: DocsChatPage, section: string): string | null {
  const key = readAnchor(section);
  if (key === null) return null;
  const heading = headingsByAnchor(page.headings).get(key);
  const searchAnchor = heading ? slugifyHeading(heading.text) : key;
  // A heading in a script that the search anchor drops (`## インストール`) has
  // no search anchor, and an empty one would match the first such heading.
  return searchAnchor ? pageSection(page.content, searchAnchor) : null;
}

/**
 * Reads the cited pages whose headings the server does not know yet, so that
 * the answer check can keep a citation's anchor only when the page has that
 * heading. It reads only pages that the model found: a read never makes a
 * page citable. A failed read drops the anchor, never the citation.
 */
async function readCitedPages(context: DocsChatToolContext, citations: readonly DocsAnswerCitation[]): Promise<void> {
  const paths = new Set<string>();
  for (const citation of citations) {
    const target = citationTarget(citation.href);
    if (target?.anchor !== undefined && context.evidence.needsHeadings(target.path)) paths.add(target.path);
  }
  await Promise.all(
    [...paths].map(async (path) => {
      const page = await context.content.readPage(path, context.signal).catch(() => null);
      if (page) context.evidence.addPage(page);
    }),
  );
}
