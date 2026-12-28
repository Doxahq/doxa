import { randomNonce } from "./encoding";
import { signatureBase, signatureParams, type SignatureParam, type SignedComponent } from "./message-signature";
import type { SigningKey } from "./signing-key";

export const SIGNATURE_LABEL = "sig1";
/** Short, because Cloudflare does not check nonces and a short life limits a replay. */
const REQUEST_SIGNATURE_SECONDS = 60;
/** Longer than any cache of the directory answer (see DIRECTORY_CACHE_SECONDS). */
const DIRECTORY_SIGNATURE_SECONDS = 3_600;
export const DIRECTORY_CACHE_SECONDS = 300;

/**
 * The Web Bot Auth headers of one request, as Cloudflare verifies them:
 * `Signature-Agent` as a structured string, and a signature over
 * `("@authority" "signature-agent")` with `tag="web-bot-auth"`.
 */
export async function requestSignatureHeaders(
  key: SigningKey,
  url: URL,
  nowSeconds: number,
  nonce: string = randomNonce(),
): Promise<Record<string, string>> {
  const signatureAgent = `"${key.signatureAgent}"`;
  const components: SignedComponent[] = [
    { id: '"@authority"', value: url.host },
    { id: '"signature-agent"', value: signatureAgent },
  ];
  const params: SignatureParam[] = [
    ["created", nowSeconds],
    ["expires", nowSeconds + REQUEST_SIGNATURE_SECONDS],
    ["keyid", key.keyId],
    ["alg", "ed25519"],
    ["nonce", nonce],
    ["tag", "web-bot-auth"],
  ];
  return { "signature-agent": signatureAgent, ...(await signHeaders(key, components, params)) };
}

/**
 * The signature of the key directory answer. It covers the authority of the
 * request (`"@authority";req`), so no other host can serve it as its own.
 */
export function directorySignatureHeaders(
  key: SigningKey,
  requestUrl: URL,
  nowSeconds: number,
  nonce: string = randomNonce(),
): Promise<Record<string, string>> {
  const components: SignedComponent[] = [{ id: '"@authority";req', value: requestUrl.host }];
  const params: SignatureParam[] = [
    ["alg", "ed25519"],
    ["keyid", key.keyId],
    ["nonce", nonce],
    ["tag", "http-message-signatures-directory"],
    ["created", nowSeconds],
    ["expires", nowSeconds + DIRECTORY_SIGNATURE_SECONDS],
  ];
  return signHeaders(key, components, params);
}

async function signHeaders(
  key: SigningKey,
  components: readonly SignedComponent[],
  params: readonly SignatureParam[],
): Promise<Record<string, string>> {
  const paramsText = signatureParams(components, params);
  const signature = await key.sign(signatureBase(components, paramsText));
  return {
    "signature-input": `${SIGNATURE_LABEL}=${paramsText}`,
    signature: `${SIGNATURE_LABEL}=:${signature}:`,
  };
}
