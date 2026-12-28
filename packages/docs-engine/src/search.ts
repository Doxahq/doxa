import {
  runtimeSearchArtifactSchema,
  runtimeSearchDocumentSchema,
  type RuntimeSearchArtifact,
  type RuntimeSearchDocument,
} from "@doxahq/docs-search/contracts";

import {
  navAncestors,
  navParents,
} from "@doxahq/contracts/docs-navigation-tree";

import type {
  RuntimeDocsNavigationInput,
  RuntimeDocsNavigationTreeInput,
  RuntimeDocsPageInput,
  RuntimeNavNode,
} from "./index";
import { normalizeHref } from "./page-href";

export {
  runtimeSearchArtifactSchema,
  runtimeSearchDocumentSchema,
  type RuntimeSearchArtifact,
  type RuntimeSearchDocument,
};

interface ParsedPageContent {
  body: string;
  description: string;
  keywords: string[];
  icon?: string;
}

interface NavigationMetadata {
  title?: string;
  breadcrumb: string[];
  section: string;
  icon?: string;
}

export function createRuntimeSearchArtifact(input: {
  contentVersion: string;
  pages: RuntimeDocsPageInput[];
  navigation?: RuntimeDocsNavigationInput | null;
  /** Replaces `navigation`. */
  navigationTree?: RuntimeDocsNavigationTreeInput | undefined;
}): RuntimeSearchArtifact {
  const treeMetadata = input.navigationTree
    ? navigationTreeMetadata(input.navigationTree)
    : null;
  return {
    schemaVersion: 1,
    contentVersion: input.contentVersion,
    documents: input.pages.map((page) =>
      buildSearchDocument(
        page,
        treeMetadata
          ? (treeMetadata.get(normalizeHref(page.route)) ??
              UNPLACED_PAGE_METADATA)
          : getNavigationMetadata(page, input.navigation),
      ),
    ),
  };
}

/**
 * Rebuilds the searchable text of one document after a manual content edit.
 *
 * Navigation-derived fields (breadcrumb, section, icon) are kept from the
 * existing document. The dashboard editor changes page bodies only, and that
 * metadata cannot be recovered from a published artifact, so recomputing it
 * would silently downgrade the search index.
 */
export function updateRuntimeSearchDocument(
  existing: RuntimeSearchDocument,
  page: RuntimeDocsPageInput,
): RuntimeSearchDocument {
  const rebuilt = createRuntimeSearchDocument(page);
  return {
    ...rebuilt,
    id: existing.id,
    slug: existing.slug,
    breadcrumb: existing.breadcrumb,
    section: existing.section,
    ...((existing.icon ?? rebuilt.icon)
      ? { icon: existing.icon ?? rebuilt.icon }
      : {}),
  };
}

/** Builds one search document when no prior index entry exists. */
export function createRuntimeSearchDocument(
  page: RuntimeDocsPageInput,
  navigation?: RuntimeDocsNavigationInput | null,
): RuntimeSearchDocument {
  return buildSearchDocument(page, getNavigationMetadata(page, navigation));
}

function buildSearchDocument(
  page: RuntimeDocsPageInput,
  navigationMetadata: NavigationMetadata,
): RuntimeSearchDocument {
  const parsed = parsePageContent(page.content);
  const slug = normalizeHref(page.route);
  const { lines } = extractSearchText(parsed.body);
  const headings = lines
    .filter((line) => line.anchor !== undefined)
    .map((line) => line.text);

  return {
    id: slug,
    slug,
    title: navigationMetadata.title ?? page.title,
    description: parsed.description,
    breadcrumb: navigationMetadata.breadcrumb,
    ...((navigationMetadata.icon ?? parsed.icon)
      ? { icon: navigationMetadata.icon ?? parsed.icon }
      : {}),
    section: navigationMetadata.section,
    headings,
    keywords: parsed.keywords,
    content: lines.map((line) => line.text).join(" "),
    lines,
  };
}

/**
 * The text of a page's code blocks, for the remote index of the docs chat.
 * It is not part of `search/index.json`: the index worker adds it when it
 * writes the remote index, so published artifacts keep their shape.
 */
export function extractSearchCode(pageContent: string): string {
  return extractSearchText(parsePageContent(pageContent).body).code;
}

function parsePageContent(content: string): ParsedPageContent {
  // Without a closing line the regex cannot match, and on a long whitespace
  // run it backtracks quadratically: skip it (a regex DoS on the API).
  const hasClosingLine = content.startsWith("---") && content.includes("\n---", 3);
  const match = hasClosingLine ? /^---\s*\r?\n([\s\S]*?)\r?\n---\s*\r?\n?/.exec(content) : null;
  if (!match) return { body: content, description: "", keywords: [] };

  const metadata = new Map<string, string>();
  for (const line of match[1].split(/\r?\n/)) {
    const separator = line.indexOf(":");
    if (separator < 0) continue;
    metadata.set(
      line.slice(0, separator).trim(),
      line.slice(separator + 1).trim(),
    );
  }

  const icon = parseScalar(metadata.get("icon"));
  return {
    body: content.slice(match[0].length),
    description: parseScalar(metadata.get("description")) ?? "",
    keywords: parseArray(metadata.get("keywords")),
    ...(icon ? { icon } : {}),
  };
}

function parseScalar(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return value
    .replace(
      /^(?:"([\s\S]*)"|'([\s\S]*)')$/,
      (_match, double, single) => double ?? single ?? value,
    )
    .trim();
}

function parseArray(value: string | undefined): string[] {
  if (!value?.startsWith("[") || !value.endsWith("]")) return [];
  return value
    .slice(1, -1)
    .split(",")
    .map((item) => parseScalar(item.trim()) ?? "")
    .filter(Boolean);
}

const UNPLACED_PAGE_METADATA: NavigationMetadata = {
  breadcrumb: [],
  section: "default",
};

/** What the navigation says about each page: its groups and parent pages, by href. */
function navigationTreeMetadata(
  navigation: RuntimeDocsNavigationTreeInput,
): ReadonlyMap<string, NavigationMetadata> {
  const metadata = new Map<string, NavigationMetadata>();
  for (const { slug, label, nodes } of navigation.sections) {
    const parents = navParents(nodes);
    nodes.forEach((node, index) => {
      if (!("href" in node)) return;
      const trail = navAncestors(parents, index)
        .reverse()
        .flatMap((ancestor) => navNodeLabel(nodes[ancestor]) ?? []);
      metadata.set(normalizeHref(node.href), {
        title: node.title,
        breadcrumb: slug === "default" ? trail : [label, ...trail],
        section: slug,
        ...(node.icon ? { icon: node.icon } : {}),
      });
    });
  }
  return metadata;
}

function navNodeLabel(node: RuntimeNavNode | undefined): string | null {
  if (!node || "spacer" in node) return null;
  return "heading" in node ? node.heading : node.title;
}

function getNavigationMetadata(
  page: RuntimeDocsPageInput,
  navigation?: RuntimeDocsNavigationInput | null,
): NavigationMetadata {
  const navigationPath = page.navigationPath?.replace(/^\/+/, "");
  if (!navigation || !navigationPath) {
    return UNPLACED_PAGE_METADATA;
  }

  const section = navigation.sections.find(
    (candidate) =>
      candidate.items.includes(navigationPath) ||
      candidate.groups?.some((group) => group.items.includes(navigationPath)),
  );
  const sectionSlug = section?.slug ?? "default";
  const group = section?.groups?.find((candidate) =>
    candidate.items.includes(navigationPath),
  );
  const sectionLabel = navigation.sectionMetadata?.[sectionSlug]?.label;
  const breadcrumb = [
    ...(sectionSlug !== "default" && sectionLabel ? [sectionLabel] : []),
    ...(group?.heading ? [group.heading] : []),
  ];

  return {
    title: navigation.navTitles?.[navigationPath],
    breadcrumb,
    section: sectionSlug,
    icon: navigation.icons?.[navigationPath],
  };
}

/**
 * Characters of code kept for one page. Code is indexed for the docs chat
 * only, so an identifier that appears only in a sample can still be found.
 * The cap keeps one page's code from filling the index.
 */
export const SEARCH_CODE_MAX_CHARS = 20_000;

interface SearchText {
  lines: RuntimeSearchDocument["lines"];
  /** The lines inside code fences, without the fences. Empty when there are none. */
  code: string;
}

const ACCORDION_START = /^<Accordion(?:\s|>|$)/;
/** The opening tag. A `>` inside a quoted value does not end it. */
const ACCORDION_TAG = /^<Accordion((?:"[^"]*"|'[^']*'|[^"'>])*)>/;
/** A tag that is still open after this many characters is not a real one. */
const ACCORDION_TAG_MAX_CHARS = 2_000;

/** The `title` of an accordion: visible text that only its attribute holds. */
function accordionTitle(attributes: string): string {
  const match = /\stitle=\{?(?:"([^"]*)"|'([^']*)')/.exec(attributes);
  return (match?.[1] ?? match?.[2] ?? "")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function extractSearchText(body: string): SearchText {
  const lines: RuntimeSearchDocument["lines"] = [];
  const code = createBoundedText(SEARCH_CODE_MAX_CHARS);
  let currentAnchor: string | undefined;
  let fenceMarker: string | null = null;
  let accordionTag = "";

  for (const rawLine of body.split(/\r?\n/)) {
    let trimmed = rawLine.trim();
    if (accordionTag || (fenceMarker === null && ACCORDION_START.test(trimmed))) {
      // Long attributes can put the opening tag on several lines.
      accordionTag = accordionTag ? `${accordionTag} ${trimmed}` : trimmed;
      const opening = ACCORDION_TAG.exec(accordionTag);
      if (!opening && accordionTag.length < ACCORDION_TAG_MAX_CHARS) continue;
      const title = opening ? accordionTitle(opening[1]) : "";
      if (title) lines.push({ text: title, ...(currentAnchor ? { anchor: currentAnchor } : {}) });
      trimmed = opening ? accordionTag.slice(opening[0].length).trim() : "";
      accordionTag = "";
    }
    const fence = /^(`{3,}|~{3,})/.exec(trimmed);
    if (fence) {
      const marker = fence[1][0];
      fenceMarker = fenceMarker === marker ? null : marker;
      continue;
    }
    if (fenceMarker !== null) {
      if (trimmed) code.add(trimmed);
      continue;
    }
    if (!trimmed) continue;

    const heading = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (heading) {
      const text = stripMarkdown(heading[2]);
      currentAnchor = heading[1].length >= 2 ? slugifyHeading(text) : undefined;
      lines.push({ text, ...(currentAnchor ? { anchor: currentAnchor } : {}) });
      continue;
    }

    if (/^(?:[-*+]\s|\d+\.\s|\|)/.test(trimmed)) continue;
    const text = stripMarkdown(trimmed);
    if (text.length < 4) continue;
    lines.push({ text, ...(currentAnchor ? { anchor: currentAnchor } : {}) });
  }

  return { lines, code: code.text() };
}

/** Lines joined by newlines, cut at `maxChars`. */
function createBoundedText(maxChars: number) {
  const parts: string[] = [];
  let length = 0;
  return {
    add(line: string): void {
      if (length >= maxChars) return;
      const separator = parts.length > 0 ? 1 : 0;
      const kept = line.slice(0, maxChars - length - separator);
      if (!kept) return;
      parts.push(kept);
      length += kept.length + separator;
    },
    text: (): string => parts.join("\n"),
  };
}

function stripMarkdown(value: string): string {
  return value
    .replace(/<[^>]+>/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/[`*_~>#]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The anchor of a heading, as search results name it. The docs chat reads one
 * section of a page by this anchor, so both must compute it the same way.
 */
export function slugifyHeading(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
}
