import {
  DOCS_INTERNAL_SITE_URL_HEADER,
  isDocsSiteUrl,
} from "@doxahq/contracts/docs-public-url";

import type {
  RendererRequestScope,
  RendererWorkerEnv,
} from "./runtime-source-selection";

/**
 * The public URL of the site that this request renders, from the dispatcher:
 *
 * - in the resolution, when the dispatcher pinned one to the request or to the
 *   isolate;
 * - in a header, for the shared renderer, which finds its content by hostname.
 *   Only the dispatcher reaches that Worker, and it removes the header from
 *   visitors' requests.
 *
 * Undefined in local development and for a site at the root of its hostname
 * in the shared renderer: the request URL is the public URL there.
 */
export function readRendererSiteUrl(input: {
  env: RendererWorkerEnv | undefined;
  requestScope: RendererRequestScope | undefined;
  headers?: Headers;
}): string | undefined {
  const resolution =
    input.requestScope?.resolution ?? input.env?.DOXA_DOCS_CONTENT_RESOLUTION;
  const siteUrl = resolution
    ? resolution.siteUrl
    : input.headers?.get(DOCS_INTERNAL_SITE_URL_HEADER);
  return siteUrl && isDocsSiteUrl(siteUrl) ? siteUrl : undefined;
}
