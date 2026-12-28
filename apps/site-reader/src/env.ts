/**
 * The site reader has no bindings. Both secrets are optional: without both,
 * the reader sends unsigned requests and the key directory answers 404.
 */
export interface SiteReaderEnv {
  /** An Ed25519 private key as a JWK in JSON (`kty` OKP, `crv` Ed25519, `x`, `d`). */
  WEB_BOT_AUTH_PRIVATE_KEY?: string;
  /** The https origin that serves the key directory, for example `https://doxa.so`. */
  WEB_BOT_AUTH_SIGNATURE_AGENT?: string;
}
