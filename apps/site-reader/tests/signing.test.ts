import { describe, expect, test, vi } from "vitest";

import { jwkThumbprint, parsePrivateJwk } from "../src/signing/jwk";
import { signatureBase, signatureParams } from "../src/signing/message-signature";
import { loadSigningKey } from "../src/signing/signing-key";
import { directorySignatureHeaders, requestSignatureHeaders } from "../src/signing/web-bot-auth";
import { generateSigningEnv, signatureBytes, signatureParamsOf, verify } from "./support/keys";

describe("JWK", () => {
  test("computes the thumbprint of the RFC 8037 example key", async () => {
    const key = { kty: "OKP", crv: "Ed25519", x: "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo" } as const;
    expect(await jwkThumbprint(key)).toBe("kPrK_qmxVWaYVA9wwBF6Iuo3vVzz7TxHCTwXBygrS4k");
  });

  test("accepts only an Ed25519 private JWK", () => {
    const x = "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo";
    const d = "nWGxne_9WmC6hEr0kuwsxERJxWl7MmkZcDusAxyuf2A";
    expect(parsePrivateJwk(JSON.stringify({ kty: "OKP", crv: "Ed25519", x, d, kid: "k" }))).toEqual({ kty: "OKP", crv: "Ed25519", x, d });
    expect(parsePrivateJwk(JSON.stringify({ kty: "OKP", crv: "Ed25519", x }))).toBeNull();
    expect(parsePrivateJwk(JSON.stringify({ kty: "EC", crv: "P-256", x, d }))).toBeNull();
    expect(parsePrivateJwk(JSON.stringify({ kty: "OKP", crv: "X25519", x, d }))).toBeNull();
    expect(parsePrivateJwk("not json")).toBeNull();
    expect(parsePrivateJwk("null")).toBeNull();
  });
});

describe("RFC 9421 signature base", () => {
  test("lists the components, then @signature-params, with no newline at the end", () => {
    const components = [
      { id: '"@authority"', value: "example.com" },
      { id: '"signature-agent"', value: '"https://signature-agent.test"' },
    ];
    const params = signatureParams(components, [["created", 1735689600], ["keyid", "k"], ["alg", "ed25519"], ["tag", "web-bot-auth"]]);
    expect(params).toBe('("@authority" "signature-agent");created=1735689600;keyid="k";alg="ed25519";tag="web-bot-auth"');
    expect(signatureBase(components, params)).toBe(
      [
        '"@authority": example.com',
        '"signature-agent": "https://signature-agent.test"',
        `"@signature-params": ${params}`,
      ].join("\n"),
    );
  });
});

describe("Web Bot Auth", () => {
  test("signs a request as Cloudflare verifies it", async () => {
    const { env, publicKey, jwk } = await generateSigningEnv();
    const key = await loadSigningKey(env);
    if (!key) throw new Error("expected a key");
    const headers = await requestSignatureHeaders(key, new URL("https://docs.acme.com/guide?x=1"), 1_735_689_600, "bm9uY2U=");

    const keyId = await jwkThumbprint({ kty: "OKP", crv: "Ed25519", x: jwk.x! });
    expect(key.keyId).toBe(keyId);
    expect(headers["signature-agent"]).toBe('"https://doxa.so"');
    expect(headers["signature-input"]).toBe(
      `sig1=("@authority" "signature-agent");created=1735689600;expires=1735689660;keyid="${keyId}";alg="ed25519";nonce="bm9uY2U=";tag="web-bot-auth"`,
    );
    const base = [
      '"@authority": docs.acme.com',
      '"signature-agent": "https://doxa.so"',
      `"@signature-params": ${signatureParamsOf(headers["signature-input"]!)}`,
    ].join("\n");
    expect(await verify(publicKey, signatureBytes(headers.signature!), base)).toBe(true);
    expect(await verify(publicKey, signatureBytes(headers.signature!), base.replace("docs.acme.com", "evil.com"))).toBe(false);
  });

  test("signs the directory for the authority of the request", async () => {
    const { env, publicKey } = await generateSigningEnv();
    const key = await loadSigningKey(env);
    if (!key) throw new Error("expected a key");
    const headers = await directorySignatureHeaders(key, new URL("https://doxa.so/.well-known/http-message-signatures-directory"), 1000, "bg==");

    expect(headers["signature-input"]).toBe(
      `sig1=("@authority";req);alg="ed25519";keyid="${key.keyId}";nonce="bg==";tag="http-message-signatures-directory";created=1000;expires=4600`,
    );
    const base = `"@authority";req: doxa.so\n"@signature-params": ${signatureParamsOf(headers["signature-input"]!)}`;
    expect(await verify(publicKey, signatureBytes(headers.signature!), base)).toBe(true);
  });

  test("turns signing off, with no failure, for unset or bad secrets", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { env } = await generateSigningEnv();
    expect(await loadSigningKey({})).toBeNull();
    expect(await loadSigningKey({ WEB_BOT_AUTH_PRIVATE_KEY: env.WEB_BOT_AUTH_PRIVATE_KEY })).toBeNull();
    expect(await loadSigningKey({ ...env, WEB_BOT_AUTH_SIGNATURE_AGENT: "http://doxa.so" })).toBeNull();
    expect(await loadSigningKey({ ...env, WEB_BOT_AUTH_PRIVATE_KEY: "{}" })).toBeNull();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  test("turns signing off when the public key is not the private key's own", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const first = await generateSigningEnv();
    const second = await generateSigningEnv();
    const mixed = { ...first.jwk, x: second.jwk.x };
    expect(await loadSigningKey({ ...first.env, WEB_BOT_AUTH_PRIVATE_KEY: JSON.stringify(mixed) })).toBeNull();
    warn.mockRestore();
  });
});
