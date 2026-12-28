import type { SiteBytesResult, SiteReaderRpc, SiteTextResult } from "@doxahq/docs-import/site";

/**
 * A `SITE_READER` binding that sends each request with the global `fetch`, so
 * a test stubs one function for all pages. The real Worker adds its rules
 * (robots.txt, limits, challenges); `apps/site-reader` tests them.
 */
export function fetchSiteReader(): SiteReaderRpc {
  return {
    readText: (urls) =>
      Promise.all(
        urls.map(async (url): Promise<SiteTextResult> => {
          const response = await fetch(url);
          if (!response.ok) return { ok: false, url, status: response.status, reason: response.status === 404 ? "not_found" : "http_error" };
          return { ok: true, url, finalUrl: response.url || url, contentType: response.headers.get("content-type"), body: await response.text() };
        }),
      ),
    readBytes: async (urls) => urls.map((url): SiteBytesResult => ({ ok: false, url, status: 404, reason: "not_found" })),
  };
}
