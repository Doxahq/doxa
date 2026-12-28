import { base64Url } from "./encoding";

/** The public half of an Ed25519 key, as the key directory publishes it. */
export interface Ed25519PublicJwk {
  kty: "OKP";
  crv: "Ed25519";
  x: string;
}

export interface Ed25519PrivateJwk extends Ed25519PublicJwk {
  d: string;
}

const BASE64_URL_32_BYTES = /^[A-Za-z0-9_-]{43}$/;

/** The key from the secret, or null when it is not an Ed25519 private JWK. */
export function parsePrivateJwk(text: string): Ed25519PrivateJwk | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const member = (name: string): unknown => Object.getOwnPropertyDescriptor(value, name)?.value;
  const [kty, crv, x, d] = [member("kty"), member("crv"), member("x"), member("d")];
  if (kty !== "OKP" || crv !== "Ed25519") return null;
  if (typeof x !== "string" || typeof d !== "string") return null;
  if (!BASE64_URL_32_BYTES.test(x) || !BASE64_URL_32_BYTES.test(d)) return null;
  return { kty, crv, x, d };
}

export function publicJwkOf(key: Ed25519PublicJwk): Ed25519PublicJwk {
  return { kty: key.kty, crv: key.crv, x: key.x };
}

/** The JWK thumbprint (RFC 7638, RFC 8037 A.3): SHA-256 of the required members in order, base64url. */
export async function jwkThumbprint(key: Ed25519PublicJwk): Promise<string> {
  const canonical = JSON.stringify({ crv: key.crv, kty: key.kty, x: key.x });
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  return base64Url(new Uint8Array(digest));
}
