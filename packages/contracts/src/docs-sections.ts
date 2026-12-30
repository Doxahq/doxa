/**
 * The section (the top tab) of a docs page.
 *
 * A Doxa site keeps the pages of a section below `/<slug>/`. An imported site
 * keeps the old addresses of its pages, so one tab can list pages below
 * several paths, and two tabs can share one. The navigation of the sections
 * therefore decides first:
 *
 * 1. The section named by the first path segment, when it lists the page.
 * 2. Else the first section that lists the page, in the order of the sections.
 * 3. Else the section named by the first path segment.
 * 4. Else the default section.
 *
 * Rules 3 and 4 are the older path rule, so a site whose pages sit below
 * their sections keeps its tabs.
 */
export interface DocsSectionRef {
  slug: string;
  default?: boolean;
}

/**
 * The hrefs that the navigation of a section lists, normalized like the href.
 * `null` or `undefined` when the section has no navigation file.
 */
export type DocsSectionListing = (slug: string) => ReadonlySet<string> | null | undefined;

/** `href` must be normalized, like the hrefs of the listing: `/a/b`, or `/`. */
export function docsSectionForHref<Section extends DocsSectionRef>(
  sections: readonly Section[],
  href: string,
  listing: DocsSectionListing,
): Section | null {
  const firstSegment = href.split("/").filter(Boolean)[0];
  const prefixed = sections.find((section) => !section.default && section.slug === firstSegment);
  if (prefixed && listing(prefixed.slug)?.has(href)) return prefixed;
  const listed = sections.find((section) => listing(section.slug)?.has(href));
  return listed ?? prefixed ?? sections.find((section) => section.default) ?? null;
}
