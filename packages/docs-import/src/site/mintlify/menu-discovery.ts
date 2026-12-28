import { collapsedParts, partAt, withPart } from "./menu-parts";
import { navigationPages, pickLanguage, type NavigationEntry } from "./navigation";
import type { PageCache } from "./page-cache";

/** A part found in full can hold collapsed parts of its own: a dropdown with tabs. A few rounds reach them all. */
const MAX_ROUNDS = 6;

export type MenuDiscovery =
  | { ok: true; nav: NavigationEntry }
  | { ok: false; reason: "blocked" }
  | { ok: false; reason: "too_large"; pageCount: number };

/**
 * The whole menu of a site. A Mintlify page expands only the part of the menu
 * that holds it. For each collapsed part, the reader reads its first page and
 * takes that part from the menu of that page. The order stays as the site
 * shows it.
 */
export async function discoverMenu(start: NavigationEntry, pages: PageCache, maxPages: number): Promise<MenuDiscovery> {
  let nav = start;
  const tried = new Set<string>();
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const parts = collapsedParts(nav).filter((part) => !tried.has(part.key));
    if (parts.length === 0) break;
    for (const part of parts) tried.add(part.key);
    const known = navigationPages(nav).size;
    if (known > maxPages) return { ok: false, reason: "too_large", pageCount: known };
    if (!(await pages.fetch(parts.map((part) => part.firstHref)))) return { ok: false, reason: "blocked" };
    for (const part of parts) {
      const page = pages.page(part.firstHref);
      const full = page?.ok ? partAt(pickLanguage(page.page.nav).nav, part.path) : undefined;
      if (full) nav = withPart(nav, part.path, full);
    }
  }
  return { ok: true, nav };
}
