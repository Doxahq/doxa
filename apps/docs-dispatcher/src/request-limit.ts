/**
 * Per-IP limit on docs requests that reach the dispatcher (SEC-007).
 *
 * Random paths, query strings and hostnames each miss the cache, so a cache
 * alone cannot stop one client from making the shared renderer and the
 * resolver database do work for every request. Hashed client files are served
 * before this check. Warm fills and pre-renders use `ctx.exports` and service
 * bindings, not the public gateway, so they are not counted.
 */
import { clientIpRateLimitKey } from "@doxahq/contracts/client-ip";

import { proxyVisitorKey } from "./proxy-host";

export interface DocsRequestLimitEnv {
  /** Workers Rate Limiting binding. Without it, nothing is limited. */
  DOCS_REQUEST_LIMITER?: RateLimit;
  /** Requests per proxy host (docs on a subpath). See `limitProxyHostRequest`. */
  DOCS_PROXY_SITE_LIMITER?: RateLimit;
}

export async function limitDocsRequest(
  request: Request,
  env: DocsRequestLimitEnv,
): Promise<Response | null> {
  const limiter = env.DOCS_REQUEST_LIMITER;
  const clientIp = request.headers.get("cf-connecting-ip");
  if (!limiter || !clientIp) return null;

  const { success } = await limiter.limit({ key: clientIpRateLimitKey(clientIp) });
  return success ? null : tooManyRequests();
}

/**
 * The limit on a proxy host. One address can carry all visitors of the
 * customer's site, so the key is the forwarded visitor address. A client that
 * calls the proxy host itself can forge that address, so the site as a whole
 * has a higher limit too.
 */
export async function limitProxyHostRequest(
  request: Request,
  env: DocsRequestLimitEnv,
): Promise<Response | null> {
  const [visitor, site] = await Promise.all([
    env.DOCS_REQUEST_LIMITER?.limit({ key: proxyVisitorKey(request) }),
    env.DOCS_PROXY_SITE_LIMITER?.limit({ key: new URL(request.url).hostname }),
  ]);
  const limited = visitor?.success === false || site?.success === false;
  return limited ? tooManyRequests() : null;
}

function tooManyRequests(): Response {
  return new Response("Too many requests.", {
    status: 429,
    headers: {
      "cache-control": "private, no-store",
      "content-type": "text/plain; charset=utf-8",
      "retry-after": "60",
    },
  });
}
