import type { DocsContentNavigationGroupDto } from "./docs-content";
import { navGroups, navLevels } from "./docs-navigation-tree";

/** One entry of a section's navigation, as the content editor sees it. */
export type DocsNavigationEntry =
  | { heading: string; groupIndex: number; depth?: number }
  | { href: string; depth?: number };

/**
 * The groups of one section as the flat list that they come from. A group that
 * goes on after a nested one appears twice with the same index, so only its
 * first part has a heading.
 */
export function navigationEntriesFromGroups(
  groups: readonly DocsContentNavigationGroupDto[],
): DocsNavigationEntry[] {
  const opened = new Set<number>();
  return groups.flatMap((group) => {
    const entries: DocsNavigationEntry[] = [];
    const { heading, groupIndex } = group;
    if (heading !== null && groupIndex !== null && !opened.has(groupIndex)) {
      opened.add(groupIndex);
      entries.push({
        heading,
        groupIndex,
        ...(group.depth ? { depth: group.depth } : {}),
      });
    }
    for (const href of group.hrefs) {
      const depth = group.pageDepths?.[href];
      entries.push({ href, ...(depth ? { depth } : {}) });
    }
    return entries;
  });
}

/**
 * The flat list as groups, in navigation order. Each group holds the pages
 * whose nearest heading it is. Pages that follow a nested group belong to the
 * outer group again, so that group appears a second time with the same index.
 */
export function groupsFromNavigationEntries(
  entries: readonly DocsNavigationEntry[],
): DocsContentNavigationGroupDto[] {
  const levels = navLevels(entries);
  const headings = navGroups(entries);
  const groups: DocsContentNavigationGroupDto[] = [];
  let open: number | null | undefined;

  entries.forEach((entry, index) => {
    const isPage = "href" in entry;
    const headingIndex = isPage ? headings[index]! : index;
    if (headingIndex !== open || !isPage) {
      const heading = headingIndex === null ? null : entries[headingIndex]!;
      groups.push(
        heading && "heading" in heading
          ? {
              heading: heading.heading,
              groupIndex: heading.groupIndex,
              hrefs: [],
              ...(heading.depth ? { depth: heading.depth } : {}),
            }
          : { heading: null, groupIndex: null, hrefs: [] },
      );
      open = headingIndex;
    }
    if (!isPage) return;
    const group = groups.at(-1)!;
    group.hrefs.push(entry.href);
    const level = levels[index]!;
    if (level > 0) {
      group.pageDepths = { ...group.pageDepths, [entry.href]: level };
    }
  });

  return groups;
}
