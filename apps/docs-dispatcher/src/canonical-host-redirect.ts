import type { DocsDomainResolution } from "@doxahq/contracts";
import { docsPublicUrl, isDocsSiteUrl } from "@doxahq/contracts/docs-public-url";

import {
  isCertificateValidationPath,
  REDIRECT_CACHE_CONTROL,
} from "./https-policy";

/**
 * Permanent redirect from the other addresses of a site to its one public
 * address. The resolver names that address only while it works:
 *
 * - `canonicalUrl`, on the `doxa.page` hostname and on every custom domain of
 *   a site on a subpath (`https://example.com/docs`);
 * - `canonicalHostname`, on the `doxa.page` hostname of a site with a custom
 *   domain.
 *
 * Every request redirects, with its path and query, except the certificate
 * validation paths.
 */

/** About one redirect in a hundred writes `docs_canonical_host_redirect`. */
export const CANONICAL_HOST_REDIRECT_LOG_SAMPLE_RATE = 0.01;

export function createCanonicalHostRedirect(
  request: Request,
  resolution: DocsDomainResolution | null,
  options: { random?: () => number } = {},
): Response | null {
  const siteUrl = readCanonicalSiteUrl(resolution);
  if (!siteUrl) return null;
  const url = new URL(request.url);
  const target = new URL(siteUrl).hostname;
  if (url.hostname === target || isCertificateValidationPath(url.pathname)) {
    return null;
  }
  // 308 keeps the method and the body of anything but a read.
  const status =
    request.method === "GET" || request.method === "HEAD" ? 301 : 308;
  logCanonicalHostRedirect(request, target, status, options.random ?? Math.random);
  return new Response(null, {
    status,
    headers: {
      location: docsPublicUrl(siteUrl, url.pathname) + url.search,
      "cache-control": REDIRECT_CACHE_CONTROL,
    },
  });
}

function readCanonicalSiteUrl(
  resolution: DocsDomainResolution | null,
): string | null {
  if (resolution?.renderTarget !== "production") return null;
  // The proxy host is the subpath, so it never redirects to it.
  if (resolution.canonicalUrl && resolution.domainKind !== "subpath") {
    return isDocsSiteUrl(resolution.canonicalUrl)
      ? resolution.canonicalUrl
      : null;
  }
  return resolution.domainKind === "doxa_subdomain" &&
    resolution.canonicalHostname &&
    isBareHostname(resolution.canonicalHostname)
    ? `https://${resolution.canonicalHostname}`
    : null;
}

/** A hostname alone: no scheme, port, path or user part can ride along. */
function isBareHostname(value: string): boolean {
  try {
    return new URL(`https://${value}`).hostname === value;
  } catch {
    return false;
  }
}

function logCanonicalHostRedirect(
  request: Request,
  target: string,
  status: number,
  random: () => number,
): void {
  if (random() >= CANONICAL_HOST_REDIRECT_LOG_SAMPLE_RATE) return;
  console.info(
    JSON.stringify({
      event: "docs_canonical_host_redirect",
      hostname: new URL(request.url).hostname,
      target,
      method: request.method,
      status,
      sampleRate: CANONICAL_HOST_REDIRECT_LOG_SAMPLE_RATE,
    }),
  );
}
