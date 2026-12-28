import type { SiteReaderEnv } from "../env";
import { base64 } from "./encoding";
import { jwkThumbprint, parsePrivateJwk, publicJwkOf, type Ed25519PublicJwk } from "./jwk";

/** A loaded Web Bot Auth key. */
export interface SigningKey {
  /** The JWK thumbprint, the `keyid` of every signature. */
  keyId: string;
  publicJwk: Ed25519PublicJwk;
  /** The origin of the key directory, for example `https://doxa.so`. */
  signatureAgent: string;
  /** The Ed25519 signature of `text`, in base64. */
  sign(text: string): Promise<string>;
}

let cached: { source: string; key: SigningKey | null } | null = null;

/**
 * The key from the secrets, kept for the life of the isolate. Null when a
 * secret is unset or not valid: the reader then sends unsigned requests, it
 * never fails because of the key.
 */
export async function loadSigningKey(env: SiteReaderEnv): Promise<SigningKey | null> {
  const privateKey = env.WEB_BOT_AUTH_PRIVATE_KEY?.trim();
  const agent = env.WEB_BOT_AUTH_SIGNATURE_AGENT?.trim();
  if (!privateKey || !agent) return null;
  const source = `${agent}\n${privateKey}`;
  if (cached?.source !== source) cached = { source, key: await createSigningKey(privateKey, agent) };
  return cached.key;
}

async function createSigningKey(privateKeyText: string, agentText: string): Promise<SigningKey | null> {
  const jwk = parsePrivateJwk(privateKeyText);
  const signatureAgent = parseSignatureAgent(agentText);
  if (!jwk || !signatureAgent) {
    console.warn("[site-reader] Web Bot Auth is off: the key or the signature agent is not valid.");
    return null;
  }
  const publicJwk = publicJwkOf(jwk);
  try {
    const signingKey = await crypto.subtle.importKey("jwk", jwk, { name: "Ed25519" }, false, ["sign"]);
    const verifyKey = await crypto.subtle.importKey("jwk", publicJwk, { name: "Ed25519" }, false, ["verify"]);
    const sign = async (text: string) => base64(new Uint8Array(await crypto.subtle.sign("Ed25519", signingKey, new TextEncoder().encode(text))));
    // A private key whose `x` is not its own would publish a key that verifies nothing.
    const probe = new TextEncoder().encode("doxa-site-reader key check");
    const probeSignature = await crypto.subtle.sign("Ed25519", signingKey, probe);
    if (!(await crypto.subtle.verify("Ed25519", verifyKey, probeSignature, probe))) {
      console.warn("[site-reader] Web Bot Auth is off: the public key does not match the private key.");
      return null;
    }
    return { keyId: await jwkThumbprint(publicJwk), publicJwk, signatureAgent, sign };
  } catch {
    console.warn("[site-reader] Web Bot Auth is off: the key does not import.");
    return null;
  }
}

/** The origin of an https URL, which a structured string can hold as it is. */
function parseSignatureAgent(text: string): string | null {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  return /^[\x21\x23-\x5b\x5d-\x7e]+$/.test(url.origin) ? url.origin : null;
}
