import type { DocsRequestContext } from "@/src/runtime/request-context";

/**
 * The public URL of the requesting site, with no last slash. A site on a
 * subpath has its base path in it, and its request URL already has the public
 * host (`start-handler.ts`).
 */
export function requestSiteUrl(
  request: Request,
  context: Pick<DocsRequestContext, "basePath"> | undefined
): string {
  return `${new URL(request.url).origin}${context?.basePath ?? ""}`;
}
