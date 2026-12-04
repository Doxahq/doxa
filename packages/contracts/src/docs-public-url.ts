/**
 * The address of a docs site on a subpath of the customer's own domain, such
 * as `https://example.com/docs`.
 *
 * The customer proxies that path, with the path kept, to the site's proxy
 * host (`acme--proxy.doxa.page`). The dispatcher resolves the proxy host,
 * removes the base path, and from there the request is a normal docs request.
 * The renderer puts the base path back on every URL that it writes.
 *
 * Two words, used the same way in every app:
 * - the **public** URL is what the visitor sees, with the base path;
 * - the **inner** path is the path inside the site, without it.
 *
 * This module has no dependencies, because the renderer's browser code uses it.
 */

/** Ends the first label of a proxy host. A project slug never contains `--`. */
const PROXY_LABEL_SUFFIX = "--proxy";

/** The longest DNS label. */
const MAX_DNS_LABEL_LENGTH = 63;

export const MAX_DOCS_BASE_PATH_LENGTH = 128;

/** A hostname with a base path, as a person types it, with room for `https://`. */
export const MAX_DOCS_ADDRESS_LENGTH = 253 + MAX_DOCS_BASE_PATH_LENGTH + 8;

/** Segments that start with a letter or digit: no `.`, `..`, `_doxa` or empty ones. */
const BASE_PATH_PATTERN = /^(?:\/[A-Za-z0-9][A-Za-z0-9._~-]*)+$/;

/** The request that checks a docs address, on a hostname or below a base path. */
export const DOCS_HEALTH_PATH = "/.well-known/doxa-health";
export const DOCS_HEALTH_HEADER = "x-doxa-renderer-health";
export const DOCS_HEALTH_VALUE = "ok";

/**
 * On the health answer of a proxy host: the proxy host and the base path that
 * the request arrived with, such as `acme--proxy.doxa.page/docs`. It tells the
 * API which site the customer's proxy reaches, and whether it kept the path.
 */
export const DOCS_PROXY_TARGET_HEADER = "x-doxa-proxy-target";

/**
 * From the dispatcher to the shared renderer: the public site URL. The
 * dispatcher removes every `x-doxa-*` header that a visitor sends.
 */
export const DOCS_INTERNAL_SITE_URL_HEADER = "x-doxa-internal-site-url";

/** `/docs` from `docs`, `/docs/` or `/docs`. Null when it cannot be a base path. */
export function normalizeDocsBasePath(input: string): string | null {
  const path = `/${input.trim().replace(/^\/+|\/+$/g, "")}`;
  return isDocsBasePath(path) ? path : null;
}

export function isDocsBasePath(value: string): boolean {
  return (
    value.length <= MAX_DOCS_BASE_PATH_LENGTH && BASE_PATH_PATTERN.test(value)
  );
}

/** True for `https://host` and `https://host/base`: no query, hash or last slash. */
export function isDocsSiteUrl(value: string): boolean {
  const url = URL.canParse(value) ? new URL(value) : null;
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) {
    return false;
  }
  const basePath = value.slice(url.origin.length);
  return (
    value.startsWith(url.origin) &&
    (basePath === "" || isDocsBasePath(basePath))
  );
}

/** The base path of a site URL: `/docs`, or an empty string at the domain root. */
export function docsBasePathOf(siteUrl: string): string {
  const { pathname } = new URL(siteUrl);
  return pathname === "/" ? "" : pathname;
}

/**
 * The public path of an inner path. The home page has no last slash below a
 * base path (`/docs`), because most web servers redirect `/docs/` to `/docs`.
 */
export function withDocsBasePath(basePath: string, innerPath: string): string {
  if (!basePath) return innerPath;
  return innerPath === "/" ? basePath : `${basePath}${innerPath}`;
}

/** The inner path of a public path, or null when the path is outside the site. */
export function stripDocsBasePath(
  basePath: string,
  publicPath: string,
): string | null {
  if (!basePath) return publicPath;
  if (publicPath === basePath) return "/";
  return publicPath.startsWith(`${basePath}/`)
    ? publicPath.slice(basePath.length)
    : null;
}

/** The absolute public URL of an inner path such as `/guide`. */
export function docsPublicUrl(siteUrl: string, innerPath: string): string {
  const { origin } = new URL(siteUrl);
  return `${origin}${withDocsBasePath(docsBasePathOf(siteUrl), innerPath)}`;
}

/** The address of a docs domain as people write it: `docs.example.com` or `example.com/docs`. */
export function docsDomainAddress(domain: {
  hostname: string;
  publicUrl?: string | null | undefined;
}): string {
  return domain.publicUrl?.replace(/^https?:\/\//, "") ?? domain.hostname;
}

/** The proxy host of a site. A slug too long for one DNS label gives way to the ID. */
export function createDocsProxyHostname(
  site: { id: string; slug: string },
  docsBaseDomain: string,
): string {
  const slugFits =
    site.slug.length + PROXY_LABEL_SUFFIX.length <= MAX_DNS_LABEL_LENGTH;
  const name = slugFits ? site.slug : site.id.replaceAll("-", "");
  return `${name}${PROXY_LABEL_SUFFIX}.${docsBaseDomain}`;
}

export function isDocsProxyHostname(
  hostname: string,
  docsBaseDomain: string | undefined,
): boolean {
  if (!docsBaseDomain) return false;
  const suffix = `${PROXY_LABEL_SUFFIX}.${docsBaseDomain}`;
  const name = hostname.endsWith(suffix)
    ? hostname.slice(0, -suffix.length)
    : "";
  return name !== "" && !name.includes(".");
}
