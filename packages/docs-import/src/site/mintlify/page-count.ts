import type { SiteFetcher } from "../fetcher";
import { siteLocation, webUrl } from "./addresses";
import type { MintlifyPageData } from "./manifest";
import { collapsedParts } from "./menu-parts";
import { navigationPages, pickLanguage } from "./navigation";
import { readSitemap } from "./sitemap";

/**
 * The number of pages that `readMintlifySite` reads, with one request: the
 * sitemap. The menu of one page shows the other parts collapsed, so without a
 * sitemap the count is known only for a menu with no collapsed part. Null when
 * it cannot tell.
 */
export async function countMintlifyPages(page: MintlifyPageData, pageUrl: string, fetcher: SiteFetcher): Promise<number | null> {
  const url = webUrl(pageUrl);
  if (!url) return null;
  const location = siteLocation(url, page);
  const { nav } = pickLanguage(page.nav);
  const menu = navigationPages(nav);
  const sitemap = await readSitemap(location, fetcher, false);
  if (sitemap.ok) return new Set([...menu.keys(), ...sitemap.hrefs]).size || null;
  return collapsedParts(nav).length === 0 && menu.size > 0 ? menu.size : null;
}
