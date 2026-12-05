import { docsPublicUrl } from "@doxahq/contracts/docs-public-url";

import type { DocsRequestContext } from "@/src/runtime/request-context";

import { requestSiteUrl } from "./request-site-url";

/**
 * /robots.txt of the requesting site. It allows every crawler and names the
 * sitemap of the same site. Crawlers read this file only at the root of a
 * domain, so a customer with docs on a subpath copies the sitemap line into
 * the file of their own site. Previews stay out of search results through
 * their `noindex` header, which a crawler must be allowed to fetch to see.
 */

const ROBOTS_HEADERS = {
  "Content-Type": "text/plain; charset=utf-8",
  "Cache-Control": "public, max-age=3600",
} as const;

export function formatRobots(siteUrl: string): string {
  return ["User-agent: *", "Allow: /", "", `Sitemap: ${docsPublicUrl(siteUrl, "/sitemap.xml")}`, ""].join(
    "\n"
  );
}

export function createRobotsResponse(
  request: Request,
  context?: DocsRequestContext
): Response {
  return new Response(formatRobots(requestSiteUrl(request, context)), {
    headers: ROBOTS_HEADERS,
  });
}
