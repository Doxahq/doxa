import type { SiteAddress } from "@doxahq/docs-import/site-address";
import type { LivePage } from "./live-page-fetch";

const MAX_SITEMAPS = 10;
const MAX_URLS = 20_000;

/**
 * The page paths in the sitemap of the live docs, without the path before the
 * docs. Null when the site has no sitemap. GitBook and Mintlify put it at the
 * start of the docs, and a site around the docs can have its own one.
 */
export async function readLivePaths(
  address: SiteAddress,
  fetchPage: (url: string) => Promise<LivePage>,
): Promise<string[] | null> {
  const starts = [...new Set([address.basePath, ""])].map((basePath) => `${address.origin}${encodeURI(basePath)}/sitemap.xml`);
  for (const start of starts) {
    const urls = await readSitemap(start, address.origin, fetchPage);
    const paths = urls.flatMap((url) => pathInside(url, address) ?? []);
    if (paths.length > 0) return [...new Set(paths)];
  }
  return null;
}

async function readSitemap(start: string, origin: string, fetchPage: (url: string) => Promise<LivePage>): Promise<string[]> {
  const first = await fetchPage(start);
  if (!first.ok) return [];
  if (!/<sitemapindex[\s>]/.test(first.body)) return locations(first.body);
  const urls: string[] = [];
  // The index is content of the site, so it cannot send Doxa to another host.
  for (const child of locations(first.body).filter((url) => isOnOrigin(url, origin)).slice(0, MAX_SITEMAPS)) {
    const sitemap = await fetchPage(child);
    if (sitemap.ok) urls.push(...locations(sitemap.body));
    if (urls.length >= MAX_URLS) break;
  }
  return urls.slice(0, MAX_URLS);
}

function locations(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/g)]
    .slice(0, MAX_URLS)
    .map(([, url = ""]) => url.replaceAll("&amp;", "&"));
}

function isOnOrigin(url: string, origin: string): boolean {
  return URL.canParse(url) && new URL(url).origin === origin;
}

function pathInside(url: string, { origin, basePath }: SiteAddress): string | null {
  if (!isOnOrigin(url, origin)) return null;
  let path: string;
  try {
    path = decodeURIComponent(new URL(url).pathname);
  } catch {
    return null;
  }
  if (path !== basePath && !path.startsWith(`${basePath}/`)) return null;
  return path.slice(basePath.length).replace(/\/+$/, "") || "/";
}
