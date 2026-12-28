/** Where the docs of a Mintlify site live: `https://acme.com` and `/docs`. */
export interface SiteLocation {
  origin: string;
  /** Empty for docs at the root of the host. */
  basePath: string;
  /**
   * The origin that the pages name as canonical, when it is not `origin`:
   * `https://acme.mintlify.dev` for docs read at `https://acme.mintlify.site`.
   * The sitemap and the links of the site can use it.
   */
  canonicalOrigin?: string;
}

const BASE_PATH = /^(?:\/[\w.~-]+){0,8}$/;

/** A URL that the reader may open, or null: http(s) only, no user name or password. */
export function webUrl(address: string, base?: string): URL | null {
  try {
    const url = new URL(address, base);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

/**
 * The base path of the docs. The manifest names it, or the config, and some
 * sites leave both empty. The path of the page that answered decides: it is
 * the base path and the page path, or the base path alone for the home page.
 */
export function findBasePath(pageUrl: URL, pageHref: string, candidates: readonly string[]): string {
  const path = trimSlash(pageUrl.pathname);
  const href = trimSlash(pageHref);
  const clean = [...candidates.map(trimSlash).filter((candidate) => BASE_PATH.test(candidate)), ""];
  const exact = clean.find((base) => path === `${base}${href}` || path === base);
  if (exact !== undefined) return exact;
  if (href && path.endsWith(href) && BASE_PATH.test(path.slice(0, -href.length))) return path.slice(0, -href.length);
  return clean.find((base) => base && (path === base || path.startsWith(`${base}/`))) ?? "";
}

/** Where the docs of the page at `pageUrl` live. */
export function siteLocation(pageUrl: URL, page: { href: string; basePaths: readonly string[]; canonicalOrigin?: string }): SiteLocation {
  const basePath = findBasePath(pageUrl, page.href, page.basePaths);
  const { canonicalOrigin } = page;
  return { origin: pageUrl.origin, basePath, ...(canonicalOrigin && canonicalOrigin !== pageUrl.origin ? { canonicalOrigin } : {}) };
}

/**
 * The address on the origin that the reader reads, for an address of the
 * site: one on the canonical origin moves to `origin`. Null for another site.
 * The reader opens only `origin`, whatever origin the site names as canonical.
 */
export function onSiteOrigin(url: URL, location: SiteLocation): URL | null {
  if (url.origin === location.origin) return url;
  if (url.origin !== location.canonicalOrigin) return null;
  return webUrl(`${url.pathname}${url.search}${url.hash}`, location.origin);
}

/** The address of a page of the site: `/essentials/code` → `https://acme.com/docs/essentials/code`. */
export function pageAddress(location: SiteLocation, href: string): string {
  return `${location.origin}${location.basePath}${trimSlash(href)}`;
}

/**
 * A link as the repository writes it: a link into the same docs becomes the
 * root path of the page without the base path. Other links stay.
 */
export function repositoryLink(address: string, location: SiteLocation): string {
  if (/^https?:\/\//i.test(address)) {
    const parsed = webUrl(address);
    const url = parsed ? onSiteOrigin(parsed, location) : null;
    if (!url) return address;
    const inside = insideBase(url.pathname, location.basePath);
    return inside === null ? address : `${inside}${url.search}${url.hash}`;
  }
  if (!address.startsWith("/") || address.startsWith("//") || !location.basePath) return address;
  const [path = "", rest = ""] = /^([^?#]*)(.*)$/s.exec(address)?.slice(1) ?? [];
  const inside = insideBase(path, location.basePath);
  return inside === null ? address : `${inside}${rest}`;
}

/**
 * The absolute address of an image, or null when it is not a web address
 * (such as `data:`). A root path is a file of the docs, below the base path.
 */
export function imageAddress(address: string, pageUrl: string, location: SiteLocation): string | null {
  if (/^[a-z][a-z\d+.-]*:/i.test(address) && !/^https?:/i.test(address)) return null;
  const isRootPath = address.startsWith("/") && !address.startsWith("//");
  const base = isRootPath && location.basePath && insideBase(address, location.basePath) === null ? `${location.origin}${location.basePath}/` : pageUrl;
  const url = webUrl(isRootPath && base !== pageUrl ? address.slice(1) : address, base);
  return url ? url.href : null;
}

function insideBase(path: string, basePath: string): string | null {
  if (!basePath) return path || "/";
  if (path === basePath || path === `${basePath}/`) return "/";
  return path.startsWith(`${basePath}/`) ? path.slice(basePath.length) : null;
}

function trimSlash(path: string): string {
  return path.replace(/\/+$/, "");
}
