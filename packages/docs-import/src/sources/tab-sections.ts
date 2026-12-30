import { gitbookSlug } from "../text";
import type { ConvertedNavNode } from "../types";

/** The slug rule of a Doxa section (`DOCS_SECTION_SLUG_PATTERN`). */
const SECTION_SLUG = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const MAX_SLUG_LENGTH = 48;
const FALLBACK_SLUG = "section";

export interface TabPart {
  title?: string | undefined;
  nodes: readonly ConvertedNavNode[];
}

/**
 * The section slug of each tab of an old site, in the order of `tabs`. Every
 * tab becomes a Doxa section, also when its pages sit below several paths or
 * share a path with another tab: the renderer finds the section of a page in
 * the navigation (`docsSectionForHref`).
 *
 * 1. A tab whose pages all sit below one path segment that no other tab uses
 *    takes that segment, so `/<slug>` stays the path of its pages.
 * 2. Every other tab takes a slug of its title, with a number when the slug
 *    is in use.
 *
 * `defaultNodes` are the pages of the default section: a path that they use is
 * no tab's own. `null` for a tab without a title and without a path of its
 * own: it joins the default section.
 */
export function tabSectionSlugs(tabs: readonly TabPart[], defaultNodes: readonly ConvertedNavNode[] = []): (string | null)[] {
  const segmentsOf = (tab: TabPart) => new Set(tab.nodes.flatMap((node) => ("href" in node ? [node.href.split("/")[1] ?? ""] : [])));
  const uses = new Map<string, number>();
  for (const tab of [...tabs, { nodes: defaultNodes }]) for (const segment of segmentsOf(tab)) uses.set(segment, (uses.get(segment) ?? 0) + 1);

  const taken = new Set(["default"]);
  const slugs = tabs.map((tab): string | null => {
    const [segment = "", ...others] = segmentsOf(tab);
    const isOwn = others.length === 0 && uses.get(segment) === 1 && SECTION_SLUG.test(segment) && !taken.has(segment);
    if (!isOwn) return null;
    taken.add(segment);
    return segment;
  });
  return tabs.map((tab, index) => {
    const own = slugs[index];
    if (own) return own;
    const title = tab.title?.trim();
    if (!title || !tab.nodes.some((node) => "href" in node)) return null;
    const slug = uniqueSlug(slugOfTitle(title), taken);
    taken.add(slug);
    return slug;
  });
}

/** `Mem0 Platform` → `mem0-platform`; `3D & AR` → `d-and-ar`; `日本語` → `section`. */
function slugOfTitle(title: string): string {
  const slug = gitbookSlug(title)
    .replace(/_+/g, "-")
    .replace(/^[^a-z]+/, "")
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+/g, "-")
    .replace(/-$/, "");
  return SECTION_SLUG.test(slug) ? slug : FALLBACK_SLUG;
}

function uniqueSlug(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let number = 2; ; number += 1) {
    const slug = `${base}-${number}`;
    if (!taken.has(slug)) return slug;
  }
}
