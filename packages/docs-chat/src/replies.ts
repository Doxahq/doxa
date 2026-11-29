import type { DocsChatFallbackReason } from "@doxahq/contracts/docs-chat";

import { markdownLink } from "./answer";
import type { DocsChatSearchHit, DocsChatSite, DocsChatSupportLink } from "./content";

/**
 * The fixed texts that the chat shows without a model answer. They never say
 * why in billing terms: a reader sees "paused", never the owner's credits.
 */

/** One text for every billing state, so a reader cannot tell which limit fired. */
const AI_ANSWERS_PAUSED = "AI answers are not available on this site right now.";

const FALLBACK_MESSAGES: Record<DocsChatFallbackReason, string> = {
  chat_off: AI_ANSWERS_PAUSED,
  not_in_plan: AI_ANSWERS_PAUSED,
  credits_exhausted: AI_ANSWERS_PAUSED,
  site_daily_cap: AI_ANSWERS_PAUSED,
  project_monthly_cap: AI_ANSWERS_PAUSED,
  rate_limited: "You asked many questions in a short time. Try again in a few minutes.",
  index_unavailable: "The assistant is updating its copy of the docs. Try again in a minute.",
  model_unavailable: "The assistant is not available right now. Try again soon.",
};

/** The answer when the docs do not cover the question. */
export function noAnswerText(site: Pick<DocsChatSite, "name" | "support">, hits: readonly DocsChatSearchHit[] = []): string {
  return joinSections([`I could not find an answer to this in the ${site.name} docs.`, pagesThatMayHelp(hits), supportLine(site.support)]);
}

/** The answer when the chat does not run the model: search results only. */
export function fallbackText(
  site: Pick<DocsChatSite, "support">,
  reason: DocsChatFallbackReason,
  hits: readonly DocsChatSearchHit[] = [],
): string {
  return joinSections([FALLBACK_MESSAGES[reason], pagesThatMayHelp(hits), supportLine(site.support)]);
}

function pagesThatMayHelp(hits: readonly DocsChatSearchHit[]): string {
  const seen = new Set<string>();
  const links: string[] = [];
  for (const hit of hits) {
    const href = hit.anchor ? `${hit.href}#${hit.anchor}` : hit.href;
    if (seen.has(hit.href)) continue;
    seen.add(hit.href);
    links.push(`- ${markdownLink(hit.title, href)}`);
    if (links.length === 5) break;
  }
  return links.length > 0 ? `These pages may help:\n${links.join("\n")}` : "";
}

/** The owner's support link. Settings validation allows only https URLs, docs paths and email addresses. */
export function supportLine(support: DocsChatSupportLink | undefined): string {
  if (!support) return "";
  const label = support.label ?? "Contact support";
  if (support.url) return `Need more help? ${markdownLink(label, support.url)}`;
  if (support.email) return `Need more help? ${markdownLink(label, `mailto:${support.email}`)}`;
  return "";
}

function joinSections(sections: readonly string[]): string {
  return sections.filter(Boolean).join("\n\n");
}
