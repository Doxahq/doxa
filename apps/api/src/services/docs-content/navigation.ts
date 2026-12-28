import type { DocsContentNavigationSectionDto } from "@doxahq/contracts";
import { groupsFromNavigationEntries } from "@doxahq/contracts/docs-navigation-groups";
import {
  normalizeNavDepths,
  removeNavPage,
} from "@doxahq/contracts/docs-navigation-tree";
import {
  readNavigationEntries,
  readSections,
  toJsonArtifact,
  type DocsNavigationSection,
  type NavigationEntry,
} from "./artifacts";
import type { EffectiveContent } from "../docs-branches/effective-tree";

interface PublishedNavigation {
  sections: DocsContentNavigationSectionDto[];
  /** The icon that the navigation gives each page. */
  iconsByHref: ReadonlyMap<string, string>;
}

export function buildPublishedNavigation(
  navigation: EffectiveContent["navigation"],
  manifestHrefs: ReadonlySet<string>,
): PublishedNavigation {
  const sections = readSections(toJsonArtifact(navigation.sectionsArtifact));
  const sectionsToRead =
    sections.length > 0
      ? sections
      : [
          {
            slug: "default",
            label: "default",
            isDefault: true,
          } satisfies DocsNavigationSection,
        ];
  const iconsByHref = new Map<string, string>();
  const navigationSections: DocsContentNavigationSectionDto[] = [];

  for (const section of sectionsToRead) {
    const nodes = navigation.documentsBySection.get(section.slug);
    if (!nodes) continue;
    const entries = readNavigationEntries(nodes);
    for (const entry of entries) {
      if ("href" in entry && entry.icon) iconsByHref.set(entry.href, entry.icon);
    }

    if (sections.length === 0) continue;
    // A heading with no page under it still becomes a group, with no hrefs,
    // so the editor can show it and fill it.
    const groups = groupsFromNavigationEntries(
      editablePageEntries(entries, manifestHrefs),
    );
    if (groups.length > 0) navigationSections.push({ ...section, groups });
  }

  return { sections: navigationSections, iconsByHref };
}

/**
 * The entries that the editor shows: only pages of the manifest, and a page
 * that is listed twice only at its last place. The child pages of a page that
 * is left out stay.
 */
function editablePageEntries(
  entries: readonly NavigationEntry[],
  manifestHrefs: ReadonlySet<string>,
): NavigationEntry[] {
  const listed = new Set<string>();
  let kept = normalizeNavDepths(entries);
  for (let index = kept.length - 1; index >= 0; index -= 1) {
    const entry = kept[index]!;
    if (!("href" in entry)) continue;
    if (!manifestHrefs.has(entry.href) || listed.has(entry.href)) {
      kept = removeNavPage(kept, index);
    } else {
      listed.add(entry.href);
    }
  }
  return kept;
}
