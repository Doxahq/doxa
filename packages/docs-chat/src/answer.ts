import { z } from "zod";

import type { DocsChatEvidence } from "./evidence";
import { normalizePagePath } from "./page-path";

/**
 * The final answer. The model never writes answer prose directly: it calls
 * `submit_answer`, and the server accepts the answer only when every citation
 * names a page that the model found in this answer's searches or reads.
 */
export const SUBMIT_ANSWER_TOOL = "submit_answer";

export const docsAnswerScopeSchema = z.enum(["supported", "partial", "unsupported"]);

export const docsAnswerCitationSchema = z.object({
  title: z.string().trim().min(1).max(200),
  href: z.string().trim().min(1).max(512),
});

export const submitAnswerInputSchema = z.object({
  scope: docsAnswerScopeSchema,
  answer: z.string().max(8_000),
  citations: z.array(docsAnswerCitationSchema).max(8),
  unsupportedReason: z.string().max(500).optional(),
});

export type DocsAnswerScope = z.infer<typeof docsAnswerScopeSchema>;
export type DocsAnswerCitation = z.infer<typeof docsAnswerCitationSchema>;
export type SubmitAnswerInput = z.infer<typeof submitAnswerInputSchema>;

/** An answer that passed the check, ready to show. */
export interface AcceptedAnswer {
  scope: DocsAnswerScope;
  /** Markdown, with the sources at the end. */
  text: string;
  citations: DocsAnswerCitation[];
}

export type AnswerCheck = { ok: true; answer: AcceptedAnswer } | { ok: false; message: string };

/**
 * Checks a submitted answer. A citation's title comes from the page, not from
 * the model, so a reader never sees a made-up page name. A citation keeps its
 * anchor only when the page that the server read has that heading, and then
 * with the heading's id on the rendered page. Any other anchor is dropped, so
 * the link opens the top of the page and never a section that does not exist.
 */
export function checkSubmittedAnswer(
  input: SubmitAnswerInput,
  evidence: DocsChatEvidence,
  noAnswerText: string,
): AnswerCheck {
  if (input.scope === "unsupported") {
    return { ok: true, answer: { scope: "unsupported", text: noAnswerText, citations: [] } };
  }
  if (!input.answer.trim()) {
    return { ok: false, message: "Supported and partial answers must include answer text." };
  }
  if (input.citations.length === 0) {
    return { ok: false, message: "Supported and partial answers need at least one citation." };
  }
  if (input.scope === "partial" && !input.unsupportedReason?.trim()) {
    return { ok: false, message: "Partial answers need unsupportedReason." };
  }

  const citations = new Map<string, DocsAnswerCitation>();
  for (const citation of input.citations) {
    const target = citationTarget(citation.href);
    if (!target) {
      return { ok: false, message: `Cite a docs page by its path, such as /guides/install: ${citation.href}` };
    }
    const title = evidence.titleFor(target.path);
    if (title === undefined) {
      return { ok: false, message: `You did not search or read ${target.path} in this answer. Cite only pages that you found.` };
    }
    const headingId = target.anchor === undefined ? null : evidence.headingId(target.path, target.anchor);
    const href = headingId === null ? target.path : `${target.path}#${headingId}`;
    citations.set(href, { title, href });
  }

  const accepted = [...citations.values()];
  return { ok: true, answer: { scope: input.scope, text: formatAnswer(input, accepted), citations: accepted } };
}

/** The answer, a line on what the docs do not cover, then the sources. */
export function formatAnswer(input: SubmitAnswerInput, citations: readonly DocsAnswerCitation[]): string {
  const sections = [withoutImages(input.answer.trim())];
  if (input.scope === "partial" && input.unsupportedReason?.trim()) {
    sections.push(`Not covered in the docs: ${withoutImages(input.unsupportedReason.trim())}`);
  }
  sections.push(`Sources: ${citations.map((citation) => markdownLink(citation.title, citation.href)).join(", ")}`);
  return sections.join("\n\n");
}

/**
 * An answer shows no images: page text can carry instructions, and an image
 * URL would load in every reader's browser (a tracking beacon). The alt text stays.
 */
export function withoutImages(markdown: string): string {
  return markdown.replace(/!\[([^\]\n]{0,200})\]\([^)\n]{0,2048}\)/g, "$1");
}

/**
 * A Markdown link whose title and destination cannot break its syntax: the
 * title escapes `\`, `[` and `]`; the destination encodes spaces and
 * parentheses. Only callers that checked the destination use it.
 */
export function markdownLink(title: string, href: string): string {
  const text = title.replace(/[\\[\]]/g, "\\$&").replace(/[\r\n]+/g, " ");
  const destination = href.replace(/[\s()<>]/g, (char) => `%${char.charCodeAt(0).toString(16).padStart(2, "0").toUpperCase()}`);
  return `[${text}](${destination})`;
}

/** A citation href as a docs page path and the anchor that the model wrote, or null. */
export function citationTarget(href: string): { path: string; anchor?: string } | null {
  const [rawPath = "", anchor, ...rest] = href.split("#");
  if (rest.length > 0) return null;
  const path = normalizePagePath(rawPath);
  if (!path) return null;
  return anchor ? { path, anchor } : { path };
}
