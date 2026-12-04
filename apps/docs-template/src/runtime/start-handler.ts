import {
  docsBasePathOf,
  withDocsBasePath,
} from "@doxahq/contracts/docs-public-url";
import {
  createStartHandler,
  defaultStreamHandler,
} from "@tanstack/react-start/server";

import { withBasePath } from "@/src/lib/base-path";

import type { DocsRequestContext } from "./request-context";

interface DocsStartRegister {
  server: {
    requestContext: DocsRequestContext;
  };
}

/** TanStack Start answers server functions below this path, whatever the site. */
const SERVER_FUNCTION_PATH_PREFIX = "/_serverFn/";

const rootStartHandler =
  createStartHandler<DocsStartRegister>(defaultStreamHandler);

/**
 * The same handler, for sites on a subpath: the script and style URLs of the
 * build get the request's base path. `cache: false`, because the next request
 * can be of another site. Sites at the root keep the cached URLs.
 */
const subpathStartHandler = createStartHandler<DocsStartRegister>({
  handler: defaultStreamHandler,
  transformAssets: {
    transform: ({ url }) => ({ href: withBasePath(url) }),
    cache: false,
  },
});

/**
 * Runs one request through TanStack Start. `request` has the inner path (no
 * base path), and `siteUrl` is the public URL of the site, when the dispatcher
 * named one.
 *
 * A site on a subpath renders with its public URL as the request URL, so the
 * router, the canonical links and the share image all name the address that
 * the visitor sees.
 */
export async function handleWithStart(
  request: Request,
  context: DocsRequestContext,
  siteUrl: string | undefined
): Promise<Response> {
  const basePath = siteUrl ? docsBasePathOf(siteUrl) : "";
  if (!siteUrl || !basePath) return rootStartHandler(request, { context });

  const publicRequest = toPublicRequest(request, new URL(siteUrl).origin, basePath);
  const response = await subpathStartHandler(publicRequest, {
    context: { ...context, basePath },
  });
  return withAbsoluteLocation(response, publicRequest.url);
}

function toPublicRequest(
  request: Request,
  publicOrigin: string,
  basePath: string
): Request {
  const { pathname, search } = new URL(request.url);
  const publicPath = pathname.startsWith(SERVER_FUNCTION_PATH_PREFIX)
    ? pathname
    : withDocsBasePath(basePath, pathname);
  return new Request(`${publicOrigin}${publicPath}${search}`, request);
}

/**
 * The router redirects to a path that already has the base path. An absolute
 * URL makes that clear to the dispatcher, which adds the base path to the
 * redirects that have none.
 */
function withAbsoluteLocation(response: Response, publicUrl: string): Response {
  const location = response.headers.get("location");
  if (!location) return response;
  const result = new Response(response.body, response);
  result.headers.set("location", new URL(location, publicUrl).href);
  return result;
}
