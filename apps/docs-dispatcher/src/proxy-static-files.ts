import { isClientAssetFileName } from "./client-asset-fallback";
import { hasOnlyPageDots } from "./page-path-dots";

/**
 * Workers Assets serves `/assets/index-abc.js` without the Worker. Below a
 * base path the URL matches no file, so the dispatcher asks the binding.
 */

/** A hashed file never changes, so a browser and the customer's CDN can keep it. */
const HASHED_FILE_CACHE_CONTROL = "public, max-age=31536000, immutable";

export async function serveProxyStaticFile(
  innerRequest: Request,
  assets: Pick<Fetcher, "fetch"> | undefined,
): Promise<Response | null> {
  if (innerRequest.method !== "GET" && innerRequest.method !== "HEAD") {
    return null;
  }
  const { pathname } = new URL(innerRequest.url);
  const file = pathname.split("/").at(-1) ?? "";
  // `/guides/v1.2` is a page, not a file.
  if (!assets || !file.includes(".") || hasOnlyPageDots(pathname)) return null;

  const asset = await assets.fetch(innerRequest);
  // 304 answers a conditional request; every other status is not a file.
  if (!asset.ok && asset.status !== 304) {
    await asset.body?.cancel();
    return null;
  }
  const response = new Response(asset.body, asset);
  // The file rules of the asset host add HSTS, which is the customer's policy here.
  response.headers.delete("strict-transport-security");
  if (isClientAssetFileName(file)) {
    response.headers.set("cache-control", HASHED_FILE_CACHE_CONTROL);
  }
  return response;
}
