import { publicJwkOf } from "./signing/jwk";
import type { SigningKey } from "./signing/signing-key";
import { DIRECTORY_CACHE_SECONDS, directorySignatureHeaders } from "./signing/web-bot-auth";

export const DIRECTORY_PATH = "/.well-known/http-message-signatures-directory";
export const DIRECTORY_CONTENT_TYPE = "application/http-message-signatures-directory+json";

/**
 * The key directory (draft-meunier-http-message-signatures-directory): the
 * public key as a JWK Set, signed for the host that asked. Every other
 * request, and every request while signing is off, answers 404.
 */
export async function serveDirectory(request: Request, key: SigningKey | null, nowSeconds: number): Promise<Response> {
  const url = new URL(request.url);
  if (!key || request.method !== "GET" || url.pathname !== DIRECTORY_PATH) return new Response(null, { status: 404 });

  const signature = await directorySignatureHeaders(key, url, nowSeconds);
  return new Response(JSON.stringify({ keys: [publicJwkOf(key.publicJwk)] }), {
    headers: {
      "content-type": DIRECTORY_CONTENT_TYPE,
      "cache-control": `public, max-age=${DIRECTORY_CACHE_SECONDS}`,
      "x-content-type-options": "nosniff",
      ...signature,
    },
  });
}
