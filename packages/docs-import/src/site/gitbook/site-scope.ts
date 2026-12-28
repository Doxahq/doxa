import type { LlmsEntry, LlmsIndex } from "./llms-index";
import type { OtherSpace, SpaceAddress, SpaceInfo } from "./space-address";

export interface ScopeSection {
  space: SpaceAddress;
  /** The name on the live site. Null for a site without sections. */
  title: string | null;
}

/**
 * What an import of a GitBook site takes: the default version and language
 * of every site section. Other versions and languages stay out.
 */
export interface SiteScope {
  site: SpaceAddress;
  /** The default section first, then the others in the order of the live site. */
  sections: ScopeSection[];
  /** The other versions and languages, which stay out. */
  variants: OtherSpace[];
  /** The space of the pasted page when it is such a variant. */
  pastedVariant: SpaceAddress | null;
}

export function siteScope(info: SpaceInfo): SiteScope {
  const listed: ScopeSection[] = info.sections.length > 0 ? info.sections : [{ space: info.site, title: null }];
  const isDefault = (section: ScopeSection) => section.space.url === info.site.url;
  const sections = [...listed.filter(isDefault), ...listed.filter((section) => !isDefault(section))];
  const urls = new Set(sections.map((section) => section.space.url));
  return {
    site: info.site,
    sections,
    variants: info.others.filter((other) => !urls.has(other.url)),
    pastedVariant: urls.has(info.space.url) ? null : info.space,
  };
}

/** The scope of a site that names no sections: one space. */
export function singleSpaceScope(space: SpaceAddress): SiteScope {
  return { site: space, sections: [{ space, title: null }], variants: [], pastedVariant: null };
}

/** The entries in `section`. The parts of other spaces below its address stay out. */
export function entriesIn(entries: readonly LlmsEntry[], section: SpaceAddress, scope: SiteScope): LlmsEntry[] {
  const own = section.url;
  const nested = spaceUrls(scope).filter((url) => url.length > own.length && url.startsWith(own));
  const keep = (list: readonly LlmsEntry[]): LlmsEntry[] =>
    list.flatMap((entry) => {
      const url = entry.isIndex ? new URL("./", entry.url) : new URL(entry.url);
      const address = `${url.origin}${url.pathname.replace(/\/?$/, "/")}`;
      if (!section.contains(url) || nested.some((other) => address.startsWith(other))) return [];
      return [{ ...entry, children: keep(entry.children) }];
    });
  return keep(entries);
}

/** The pages of the scope that the index lists. Null when a section or a group links to its own index without its pages. */
export function countListedPages(index: LlmsIndex, scope: SiteScope): number | null {
  const all = index.sections.flatMap((section) => section.entries);
  let count = 0;
  for (const section of scope.sections) {
    const stack = entriesIn(all, section.space, scope);
    if (stack.length === 0) return null;
    for (let entry = stack.pop(); entry; entry = stack.pop()) {
      if (entry.isIndex && entry.children.length === 0) return null;
      if (!entry.isIndex) count += 1;
      stack.push(...entry.children);
    }
  }
  return count || null;
}

function spaceUrls(scope: SiteScope): string[] {
  return [
    ...scope.sections.map((section) => section.space.url),
    ...scope.variants.map((variant) => variant.url),
    ...(scope.pastedVariant ? [scope.pastedVariant.url] : []),
  ];
}
