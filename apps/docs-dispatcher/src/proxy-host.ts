import type { DocsDomainResolution } from "@doxahq/contracts";
import { clientIpRateLimitKey } from "@doxahq/contracts/client-ip";
import {
  DOCS_HEALTH_HEADER,
  DOCS_HEALTH_PATH,
  DOCS_HEALTH_VALUE,
  DOCS_PROXY_TARGET_HEADER,
  docsBasePathOf,
  docsPublicUrl,
  isDocsBasePath,
  isDocsProxyHostname,
  stripDocsBasePath,
} from "@doxahq/contracts/docs-public-url";

/**
 * Docs on a subpath of the customer's own site (`https://example.com/docs`).
 *
 * The customer's server proxies that path to `acme--proxy.doxa.page`. This
 * module translates at the edge of the dispatcher, in both directions:
 *
 * - the request, from the public address to the inner one (`toInnerRequest`);
 * - redirects of the answer, from the inner address to the public one
 *   (`withPublicLocation`).
 *
 * Everything between the two sees a normal docs host, so routing, caching and
 * saved HTML have no subpath rules. The renderer writes the base path into the
 * page, from the site URL of the resolution.
 */

export interface ProxyHostEnv {
  DOXA_DOCS_BASE_DOMAIN?: string;
}

/** A resolution of a proxy host whose subpath passed its check. */
export type SubpathResolution = DocsDomainResolution & { publicUrl: string };

export function isProxyHostRequest(request: Request, env: ProxyHostEnv): boolean {
  return isDocsProxyHostname(
    new URL(request.url).hostname,
    env.DOXA_DOCS_BASE_DOMAIN,
  );
}

export function isSubpathResolution(
  resolution: DocsDomainResolution | null,
): resolution is SubpathResolution {
  return resolution?.publicUrl !== undefined;
}

/**
 * Answers the route check of the API. It needs no resolution: a subpath has
 * none before its first check passes. The answer names the proxy host and the
 * base path that the request arrived with, so the API sees which site the
 * customer's proxy reaches and whether the proxy kept the path.
 */
export function createProxyHealthResponse(request: Request): Response | null {
  const { hostname, pathname } = new URL(request.url);
  if (!pathname.endsWith(DOCS_HEALTH_PATH)) return null;
  const basePath = pathname.slice(0, -DOCS_HEALTH_PATH.length);
  if (basePath !== "" && !isDocsBasePath(basePath)) return null;
  return new Response(null, {
    status: 204,
    headers: {
      "cache-control": "no-store",
      [DOCS_HEALTH_HEADER]: DOCS_HEALTH_VALUE,
      [DOCS_PROXY_TARGET_HEADER]: `${hostname}${basePath}`,
    },
  });
}

/**
 * The request as the site itself sees it, or null when the path is outside
 * the subpath:
 *
 * - the URL loses the base path;
 * - an `Origin` that is the public one becomes the inner one, so the
 *   same-origin checks of chat and "Try it" stay exact. Any other origin
 *   stays, and fails them;
 * - `cf-connecting-ip` becomes the visitor's address (`readVisitorIp`).
 */
export function toInnerRequest(
  request: Request,
  resolution: SubpathResolution,
): Request | null {
  const url = new URL(request.url);
  const innerPath = stripDocsBasePath(
    docsBasePathOf(resolution.publicUrl),
    url.pathname,
  );
  if (innerPath === null) return null;
  url.pathname = innerPath;

  const headers = new Headers(request.headers);
  if (headers.get("origin") === new URL(resolution.publicUrl).origin) {
    headers.set("origin", url.origin);
  }
  const visitorIp = readVisitorIp(request);
  if (visitorIp) headers.set("cf-connecting-ip", visitorIp);
  return new Request(new Request(url, request), { headers });
}

/**
 * Redirects below the proxy host point to the public address instead. The
 * renderer's own redirects already name the public host, so they stay.
 */
export function withPublicLocation(
  response: Response,
  innerRequest: Request,
  resolution: SubpathResolution,
): Response {
  const location = response.headers.get("location");
  if (!location || !URL.canParse(location, innerRequest.url)) return response;
  const target = new URL(location, innerRequest.url);
  if (target.origin !== new URL(innerRequest.url).origin) return response;

  const result = new Response(response.body, response);
  result.headers.set(
    "location",
    docsPublicUrl(resolution.publicUrl, target.pathname) +
      target.search +
      target.hash,
  );
  return result;
}

/**
 * The visitor's address behind the customer's proxy. `cf-connecting-ip` is
 * the proxy there: one address for all visitors, and for every Cloudflare
 * Worker in another zone even the same one. The first `x-forwarded-for` entry
 * is the visitor, but a client that calls the proxy host itself can send any
 * value. So it only separates visitors, and every limit that uses it also has
 * a limit per site.
 */
export function readVisitorIp(request: Request): string | null {
  const forwarded = request.headers
    .get("x-forwarded-for")
    ?.split(",", 1)[0]
    ?.trim();
  return forwarded && IP_ADDRESS_PATTERN.test(forwarded)
    ? forwarded
    : request.headers.get("cf-connecting-ip");
}

const IP_ADDRESS_PATTERN = /^[0-9a-f:.]{2,45}$/i;

/** A key per visitor of one site, so two sites never share a visitor's limit. */
export function proxyVisitorKey(request: Request): string {
  const visitorIp = readVisitorIp(request) ?? "unknown";
  return `${new URL(request.url).hostname}|${clientIpRateLimitKey(visitorIp)}`;
}

/** For a proxy host with no working subpath, and for a path outside it. */
export function createProxyNotFoundResponse(): Response {
  return proxyTextResponse(404, "No documentation is served at this address.");
}

/** Without the resolution nobody knows the base path, so there is no fallback render. */
export function createProxyUnavailableResponse(): Response {
  const response = proxyTextResponse(
    503,
    "The documentation is temporarily unavailable.",
  );
  response.headers.set("retry-after", "10");
  return response;
}

function proxyTextResponse(status: number, text: string): Response {
  return new Response(text, {
    status,
    headers: {
      "cache-control": "private, no-store",
      "content-type": "text/plain; charset=utf-8",
    },
  });
}
