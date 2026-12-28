/** The target of a link to a heading of its own page. */
export const SAME_PAGE = "#";

/** Where the live docs are: `https://acme.com/docs` has the origin and the base path `/docs`. */
export interface SiteAddress {
  origin: string;
  /** Empty when the docs are at the root. */
  basePath: string;
}

export function pageUrl(site: SiteAddress, href: string): string {
  const path = href === "/" ? site.basePath || "/" : `${site.basePath}${href}`;
  return new URL(encodeURI(decodePath(path)), site.origin).href;
}

/**
 * The target of a link in a form that both sites share: the page path for a
 * link inside the docs, else the full URL. `pageHref` is the path of the page
 * with the link. The part after `#` does not count, because each docs tool
 * names its headings by its own rule.
 */
export function linkTarget(href: string, page: { url: string; site: SiteAddress }): string {
  let url: URL;
  try {
    url = new URL(href, page.url);
  } catch {
    return href;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return href;
  const path = cleanPath(url.pathname);
  const { origin, basePath } = page.site;
  if (url.origin !== origin) return externalTarget(url, path);
  if (url.hash && path === cleanPath(new URL(page.url).pathname)) return SAME_PAGE;
  if (path === (basePath || "/")) return "/";
  return path.startsWith(`${basePath}/`) ? path.slice(basePath.length) : externalTarget(url, path);
}

function externalTarget(url: URL, path: string): string {
  return `${url.host.replace(/^www\./, "")}${path === "/" ? "" : path}${url.search}`;
}

function cleanPath(pathname: string): string {
  const path = decodePath(pathname).replace(/\/{2,}/g, "/");
  return path.length > 1 ? path.replace(/\/$/, "").replace(/\.mdx?$/, "") : "/";
}

function decodePath(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}
