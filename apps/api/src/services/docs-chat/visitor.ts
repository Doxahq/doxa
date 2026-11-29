/** Hex characters kept from the hash: enough to group a visitor's questions. */
const HASH_HEX_CHARS = 32;

/**
 * A keyed hash of a visitor's rate-limit key, per site. It groups one
 * visitor's questions on the AI assistant page and it cannot be turned back into an
 * address: an IPv4 key has only 2^32 values, so a plain hash would not do.
 * Without a key, visitors are not told apart.
 */
export function createVisitorHasher(secret: string | undefined): (siteId: string, clientKey: string) => Promise<string> {
  if (!secret || secret.length < 32) return async () => "unkeyed";
  const key = crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return async (siteId, clientKey) => {
    const signature = await crypto.subtle.sign("HMAC", await key, new TextEncoder().encode(`${siteId}\n${clientKey}`));
    return [...new Uint8Array(signature)]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("")
      .slice(0, HASH_HEX_CHARS);
  };
}
