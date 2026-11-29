import type { DocsChatRuleAction } from "@doxahq/contracts/docs-chat";

/**
 * What the chat reads. The API implements these ports over the published
 * version of one site; the chat never names a site, a version or a storage
 * key itself.
 */

export interface DocsChatSearchHit {
  /** The page path, for example `/guides/install`. */
  href: string;
  title: string;
  /** The best matching line of the page. */
  snippet: string;
  /** The heading anchor of that line, when it has one. */
  anchor?: string;
  /** The navigation trail, for example `["Guides", "Install"]`. */
  breadcrumb?: readonly string[];
}

/** A heading of the rendered page. */
export interface DocsChatPageHeading {
  /** The heading's `id` on the rendered page: the anchor that a link to it must use. */
  id: string;
  /** The heading's text, without markup. */
  text: string;
}

export interface DocsChatPage {
  href: string;
  title: string;
  /** The page source (MDX). */
  content: string;
  /** The headings of the rendered page, in page order. */
  headings: readonly DocsChatPageHeading[];
}

export interface DocsChatContent {
  search(query: string, limit: number, signal: AbortSignal): Promise<DocsChatSearchHit[]>;
  /** The published page at this path, or null. */
  readPage(href: string, signal: AbortSignal): Promise<DocsChatPage | null>;
}

export interface DocsChatPageRef {
  href: string;
  title: string;
}

export interface DocsChatRuleSetting {
  triggers: readonly string[];
  action: DocsChatRuleAction;
  text: string;
}

export interface DocsChatSupportLink {
  url?: string;
  email?: string;
  label?: string;
}

/** The site, as the chat needs it. Every field comes from published settings. */
export interface DocsChatSite {
  name: string;
  /** Pages listed in the system prompt, so the model can pick one by title. */
  pages: readonly DocsChatPageRef[];
  /** The owner's instructions. They add to the rules; they never replace them. */
  instructions?: string;
  rules?: readonly DocsChatRuleSetting[];
  support?: DocsChatSupportLink;
}
