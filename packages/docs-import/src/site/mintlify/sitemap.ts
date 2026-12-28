import type { SiteFetcher, SiteFetchFailure } from "../fetcher";
import { onSiteOrigin, repositoryLink, webUrl, type SiteLocation } from "./addresses";

/** A sitemap index of a large site lists a few sitemaps. */
const MAX_SITEMAPS = 20;
const MAX_ADDRESSES = 50_000;
const MAX_ADDRESS_LENGTH = 2_000;

export type SitemapResult =
  /** The page hrefs, without the base path, in sitemap order. */
  | { ok: true; hrefs: string[] }
  | { ok: false; reason: SiteFetchFailure | "not_a_sitemap" | "index" };

/** `https://acme.com/docs/sitemap.xml`. */
export function sitemapAddress(location: SiteLocation): string {
  return `${location.origin}${location.basePath}/sitemap.xml`;
}

/**
 * The pages that the sitemap of the docs lists: only addresses of the site
 * (its origin or its canonical origin) inside the base path. `followIndex` reads the sitemaps of a sitemap
 * index in one more batch; without it an index answers `index`.
 */
export async function readSitemap(location: SiteLocation, fetcher: SiteFetcher, followIndex: boolean): Promise<SitemapResult> {
  const [answer] = await fetcher.text([sitemapAddress(location)]);
  if (!answer) return { ok: false, reason: "no_answer" };
  if (!answer.ok) return { ok: false, reason: answer.reason };
  const document = readLocations(answer.body);
  if (document === null) return { ok: false, reason: "not_a_sitemap" };
  if (!document.isIndex) return { ok: true, hrefs: pageHrefs(document.locations, location) };
  if (!followIndex) return { ok: false, reason: "index" };
  const sitemaps = document.locations.flatMap((address) => sitemapOnSite(address, location) ?? []).slice(0, MAX_SITEMAPS);
  const answers = sitemaps.length > 0 ? await fetcher.text(sitemaps) : [];
  const failure = answers.find((result) => !result.ok && (result.reason === "blocked" || result.reason === "robots"));
  if (failure && !failure.ok) return { ok: false, reason: failure.reason };
  const locations = answers.flatMap((result) => (result.ok ? (readLocations(result.body)?.locations ?? []) : []));
  return { ok: true, hrefs: pageHrefs(locations, location) };
}

/** The `<loc>` values of a sitemap, or null for a document that is not one. */
function readLocations(xml: string): { isIndex: boolean; locations: string[] } | null {
  const head = xml.slice(0, 2_000);
  const isIndex = /<sitemapindex[\s>]/i.test(head);
  if (!isIndex && !/<urlset[\s>]/i.test(head)) return null;
  const locations: string[] = [];
  const pattern = /<loc>\s*([^<\s]{1,2000})\s*<\/loc>/gi;
  for (let match = pattern.exec(xml); match && locations.length < MAX_ADDRESSES; match = pattern.exec(xml)) {
    if (match[1]!.length <= MAX_ADDRESS_LENGTH) locations.push(decodeXml(match[1]!));
  }
  return { isIndex, locations };
}

function pageHrefs(locations: readonly string[], location: SiteLocation): string[] {
  const hrefs = new Set<string>();
  for (const address of locations) {
    if (!isInsideDocs(address, location)) continue;
    const href = repositoryLink(address, location).replace(/[?#].*$/, "").replace(/(.)\/+$/, "$1");
    if (href.startsWith("/") && !/\.[a-z\d]{2,5}$/i.test(href)) hrefs.add(href);
  }
  return [...hrefs];
}

/** An address of the site inside the base path: `repositoryLink` turns only such an address into a root path. */
function isInsideDocs(address: string, location: SiteLocation): boolean {
  const url = webUrl(address);
  return url !== null && onSiteOrigin(url, location) !== null && repositoryLink(url.href, location) !== url.href;
}

/** The address of a sitemap of the index on the origin that the reader reads, or null for one outside the docs. */
function sitemapOnSite(address: string, location: SiteLocation): string | null {
  const url = webUrl(address);
  const onSite = url ? onSiteOrigin(url, location) : null;
  return onSite && isInsideDocs(address, location) ? onSite.href : null;
}

const XML_ENTITIES: Readonly<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeXml(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|apos);/g, (_entity, name: string) => XML_ENTITIES[name] ?? "");
}
