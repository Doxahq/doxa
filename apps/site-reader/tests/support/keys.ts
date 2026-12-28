import type { SiteReaderEnv } from "../../src/env";

/** A new Ed25519 key, and the secrets that hold it. */
export async function generateSigningEnv(agent = "https://doxa.so"): Promise<{ env: SiteReaderEnv; publicKey: CryptoKey; jwk: JsonWebKey }> {
  const pair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
  if (!("privateKey" in pair)) throw new Error("expected a key pair");
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  if (jwk instanceof ArrayBuffer) throw new Error("expected a JWK");
  return {
    env: { WEB_BOT_AUTH_PRIVATE_KEY: JSON.stringify(jwk), WEB_BOT_AUTH_SIGNATURE_AGENT: agent },
    publicKey: pair.publicKey,
    jwk,
  };
}

/** `sig1=:abc=:` → the signature bytes. */
export function signatureBytes(header: string | null): Uint8Array<ArrayBuffer> {
  const match = /^sig1=:([A-Za-z0-9+/=]+):$/.exec(header ?? "");
  if (!match) throw new Error(`not a signature: ${header}`);
  return Uint8Array.from(atob(match[1]!), (char) => char.charCodeAt(0));
}

/** `sig1=(...);a=1` → `(...);a=1`. */
export function signatureParamsOf(header: string | null): string {
  if (!header?.startsWith("sig1=")) throw new Error(`not a signature input: ${header}`);
  return header.slice("sig1=".length);
}

export function verify(publicKey: CryptoKey, signature: Uint8Array<ArrayBuffer>, base: string): Promise<boolean> {
  return crypto.subtle.verify("Ed25519", publicKey, signature, new TextEncoder().encode(base));
}
