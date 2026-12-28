import type { SiteFetcher } from "../fetcher";
import { parseLlmsIndex } from "./llms-index";
import { failOnRefusal, noIndex } from "./read-failure";
import { singleSpaceScope, siteScope, type SiteScope } from "./site-scope";
import { readSpaceInfo, SpaceAddress } from "./space-address";

export const INDEX_FILE = "llms.txt";
/** The deepest folders that the reader tries for `llms.txt` when the page has no space data. */
const MAX_PREFIXES = 8;

export interface LocatedSite {
  scope: SiteScope;
  /** True when the page had no space data, so the reader guessed the space from the `llms.txt` files. */
  guessed: boolean;
  /** The index, when finding the site already read it. */
  index?: { url: string; body: string };
}

/** The site of the pasted page: from the data of the page, else from the `llms.txt` files of its folders. */
export async function locateSite(start: URL, fetcher: SiteFetcher): Promise<LocatedSite> {
  const [page] = await fetcher.text([start.href]);
  if (page && !page.ok) failOnRefusal(page, start.host);
  const pageUrl = page?.ok ? new URL(page.finalUrl) : start;
  const info = page?.ok ? readSpaceInfo(page.body, pageUrl) : null;
  if (info) return { scope: siteScope(info), guessed: false };

  const answers = await fetcher.text(folderPrefixes(pageUrl).map((prefix) => `${pageUrl.origin}${prefix}${INDEX_FILE}`));
  const indexes: { url: string; body: string; partial: boolean }[] = [];
  for (const answer of answers) {
    if (!answer.ok) {
      failOnRefusal(answer, start.host);
      continue;
    }
    const url = new URL(answer.finalUrl);
    if (url.origin !== pageUrl.origin || !url.pathname.endsWith(`/${INDEX_FILE}`)) continue;
    const parsed = parseLlmsIndex(answer.body, answer.finalUrl);
    if (parsed.sections.length > 0) indexes.push({ url: answer.finalUrl, body: answer.body, partial: parsed.isPartial });
  }
  // The longest folder with the index of a whole site, else the shortest folder with any index.
  const chosen = indexes.find((index) => !index.partial) ?? indexes.at(-1);
  if (!chosen) throw noIndex(start.host);
  const space = new SpaceAddress(pageUrl.origin, new URL("./", chosen.url).pathname);
  return { scope: singleSpaceScope(space), guessed: true, index: { url: chosen.url, body: chosen.body } };
}

/** `/a/b/c` → `/a/b/c/`, `/a/b/`, `/a/`, `/`: the deepest first. */
function folderPrefixes(url: URL): string[] {
  const segments = url.pathname.split("/").filter(Boolean).slice(0, MAX_PREFIXES - 1);
  return segments.map((_segment, at) => `/${segments.slice(0, segments.length - at).join("/")}/`).concat("/");
}
