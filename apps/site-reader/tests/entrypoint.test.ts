import { SITE_READER_BATCH } from "@doxahq/docs-import/site";
import { afterEach, describe, expect, test, vi } from "vitest";

vi.mock("cloudflare:workers", () => ({
  WorkerEntrypoint: class {
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
  },
}));

import worker, { SiteReader } from "../src/index";
import { DIRECTORY_CONTENT_TYPE, DIRECTORY_PATH } from "../src/directory";
import type { SiteReaderEnv } from "../src/env";
import { SITE_READER_LIMITS } from "../src/limits";
import { readFiles } from "../src/reader";
import { fakeFetch, html, readerDeps, robotsNotFound, type Route } from "./support/fake-fetch";
import { generateSigningEnv, signatureBytes, signatureParamsOf, verify } from "./support/keys";

function reader(env: SiteReaderEnv = {}) {
  // The mocked WorkerEntrypoint never reads the context.
  return new SiteReader({} as ExecutionContext, env);
}

function serve(route: Route) {
  const site = fakeFetch(route);
  vi.stubGlobal("fetch", site.fetch);
  return site;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("SiteReader RPC", () => {
  test("keeps the batch size of the contract", () => {
    expect(SITE_READER_LIMITS.urlsPerCall).toBe(SITE_READER_BATCH);
  });

  test("reads text pages in the order of the input, whatever order they answer in", async () => {
    serve(async (request) => {
      const { pathname } = new URL(request.url);
      if (pathname === "/robots.txt") return robotsNotFound();
      const index = Number(pathname.slice("/page-".length));
      await new Promise((resolve) => setTimeout(resolve, (10 - index) * 2));
      return new Response(`# Page ${index}`, { headers: { "content-type": "text/markdown; charset=utf-8" } });
    });
    const urls = Array.from({ length: 10 }, (_, index) => `https://order.acme.com/page-${index}`);

    const results = await reader().readText(urls);

    expect(results.map((result) => result.ok && result.body)).toEqual(urls.map((_, index) => `# Page ${index}`));
    expect(results[3]).toEqual({
      ok: true,
      url: urls[3],
      finalUrl: urls[3],
      contentType: "text/markdown; charset=utf-8",
      body: "# Page 3",
    });
  });

  test("reads files as bytes", async () => {
    serve((request) =>
      new URL(request.url).pathname === "/robots.txt"
        ? robotsNotFound()
        : new Response(new Uint8Array([137, 80, 78, 71]), { headers: { "content-type": "image/png" } }),
    );
    const [result] = await reader().readBytes(["https://files.acme.com/logo.png"]);
    expect(result).toEqual({
      ok: true,
      url: "https://files.acme.com/logo.png",
      finalUrl: "https://files.acme.com/logo.png",
      contentType: "image/png",
      bytes: new Uint8Array([137, 80, 78, 71]),
    });
  });

  test("decodes the charset of the answer", async () => {
    serve((request) =>
      new URL(request.url).pathname === "/robots.txt"
        ? robotsNotFound()
        : new Response(new Uint8Array([0x63, 0x61, 0x66, 0xe9]), { headers: { "content-type": "text/plain; charset=iso-8859-1" } }),
    );
    const [result] = await reader().readText(["https://latin.acme.com/a.txt"]);
    expect(result!.ok && result!.body).toBe("café");
  });

  test("refuses a call with too many addresses or with values that are not addresses", async () => {
    const urls = Array.from({ length: SITE_READER_BATCH + 1 }, (_, index) => `https://many.acme.com/${index}`);
    await expect(reader().readText(urls)).rejects.toThrow(RangeError);
    // The RPC input crosses a Worker boundary, so the reader checks it at run time.
    await expect(readFiles([42], readerDeps(fakeFetch(() => html("x")).fetch))).rejects.toThrow(TypeError);
    await expect(readFiles("https://a.com/", readerDeps(fakeFetch(() => html("x")).fetch))).rejects.toThrow(TypeError);
  });

  test("answers no_answer for an address that the reader may not open, without a request", async () => {
    const site = serve(() => html("x"));
    const results = await reader().readText(["http://docs.acme.com/", "https://127.0.0.1/", "https://localhost/"]);
    expect(results.map((result) => !result.ok && result.reason)).toEqual(["no_answer", "no_answer", "no_answer"]);
    expect(site.requests).toHaveLength(0);
  });

  test("reads robots.txt once per origin, and never opens a page that it forbids", async () => {
    const site = serve((request) => {
      const { pathname } = new URL(request.url);
      if (pathname === "/robots.txt") return new Response("User-agent: *\nDisallow: /private\n", { headers: { "content-type": "text/plain" } });
      return html(`<h1>${pathname}</h1>`);
    });
    const urls = ["https://robots.acme.com/a", "https://robots.acme.com/private/b", "https://robots.acme.com/c"];

    const results = await reader().readText(urls);

    expect(results.map((result) => result.ok || result.reason)).toEqual([true, "robots", true]);
    expect(results[1]).toEqual({ ok: false, url: urls[1], status: null, reason: "robots" });
    expect(site.urls().filter((url) => url.endsWith("/robots.txt"))).toHaveLength(1);
    expect(site.urls()).not.toContain(urls[1]);

    // The policy stays in isolate memory for the next call.
    await reader().readText(["https://robots.acme.com/d"]);
    expect(site.urls().filter((url) => url.endsWith("/robots.txt"))).toHaveLength(1);
  });

  test("reads nothing from an origin whose robots.txt fails with a 5xx", async () => {
    const site = serve((request) => (new URL(request.url).pathname === "/robots.txt" ? new Response("", { status: 500 }) : html("x")));
    const results = await reader().readText(["https://down.acme.com/a", "https://down.acme.com/b"]);
    expect(results.map((result) => !result.ok && result.reason)).toEqual(["robots", "robots"]);
    expect(site.urls()).toEqual(["https://down.acme.com/robots.txt"]);
  });

  test("sends at most 4 requests to one origin and 8 in all", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const perOrigin = new Map<string, { now: number; max: number }>();
    serve(async (request) => {
      const url = new URL(request.url);
      if (url.pathname === "/robots.txt") return robotsNotFound();
      const own = perOrigin.get(url.host) ?? { now: 0, max: 0 };
      perOrigin.set(url.host, own);
      inFlight += 1;
      own.now += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      own.max = Math.max(own.max, own.now);
      await new Promise((resolve) => setTimeout(resolve, 3));
      inFlight -= 1;
      own.now -= 1;
      return html("<p>page</p>");
    });

    const oneOrigin = Array.from({ length: 16 }, (_, index) => `https://pace-one.acme.com/${index}`);
    await reader().readText(oneOrigin);
    expect(perOrigin.get("pace-one.acme.com")!.max).toBe(4);

    inFlight = 0;
    maxInFlight = 0;
    const hosts = ["pace-a", "pace-b", "pace-c", "pace-d"];
    const mixed = Array.from({ length: 16 }, (_, index) => `https://${hosts[index % 4]}.acme.com/${index}`);
    await reader().readText(mixed);
    expect(maxInFlight).toBe(8);
    for (const host of hosts) expect(perOrigin.get(`${host}.acme.com`)!.max).toBeLessThanOrEqual(4);
  });

  test("stops a text page above 8 MB and keeps the other pages", async () => {
    const megabyte = new Uint8Array(1024 * 1024).fill(97);
    serve((request) => {
      const { pathname } = new URL(request.url);
      if (pathname === "/robots.txt") return robotsNotFound();
      if (pathname === "/small") return html("<p>small</p>");
      let sent = 0;
      return new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            if (sent === 9) controller.close();
            else {
              sent += 1;
              controller.enqueue(megabyte);
            }
          },
        }),
        { headers: { "content-type": "text/plain" } },
      );
    });
    const results = await reader().readText(["https://big.acme.com/large", "https://big.acme.com/small"]);
    expect(results[0]).toEqual({ ok: false, url: "https://big.acme.com/large", status: 200, reason: "too_large" });
    expect(results[1]!.ok).toBe(true);
  });

  test("signs every request when both secrets are set", async () => {
    const { env, publicKey } = await generateSigningEnv();
    const site = serve((request) => (new URL(request.url).pathname === "/robots.txt" ? robotsNotFound() : html("ok")));
    await reader(env).readText(["https://signed.acme.com/a"]);

    for (const request of site.requests) {
      expect(request.headers.get("signature-agent")).toBe('"https://doxa.so"');
      const params = signatureParamsOf(request.headers.get("signature-input"));
      const base = `"@authority": signed.acme.com\n"signature-agent": "https://doxa.so"\n"@signature-params": ${params}`;
      expect(await verify(publicKey, signatureBytes(request.headers.get("signature")), base)).toBe(true);
    }
  });

  test("sends unsigned requests when the secrets are unset", async () => {
    const site = serve((request) => (new URL(request.url).pathname === "/robots.txt" ? robotsNotFound() : html("ok")));
    await reader().readText(["https://unsigned.acme.com/a"]);
    expect(site.requests.every((request) => !request.headers.has("signature") && !request.headers.has("signature-agent"))).toBe(true);
  });
});

describe("fetch handler", () => {
  const directoryRequest = (init: RequestInit = {}) => new Request(`https://doxa.so${DIRECTORY_PATH}`, init);

  test("serves the signed key directory when signing is set", async () => {
    const { env, publicKey, jwk } = await generateSigningEnv();
    const response = await worker.fetch(directoryRequest(), env);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(DIRECTORY_CONTENT_TYPE);
    expect(await response.json()).toEqual({ keys: [{ kty: "OKP", crv: "Ed25519", x: jwk.x }] });
    const params = signatureParamsOf(response.headers.get("signature-input"));
    expect(params).toMatch(/^\("@authority";req\);alg="ed25519";keyid="[A-Za-z0-9_-]{43}";nonce="[^"]+";tag="http-message-signatures-directory";created=\d+;expires=\d+$/);
    const base = `"@authority";req: doxa.so\n"@signature-params": ${params}`;
    expect(await verify(publicKey, signatureBytes(response.headers.get("signature")), base)).toBe(true);
  });

  test("answers 404 for the directory while signing is off, and for every other request", async () => {
    const { env } = await generateSigningEnv();
    expect((await worker.fetch(directoryRequest(), {})).status).toBe(404);
    expect((await worker.fetch(directoryRequest({ method: "POST" }), env)).status).toBe(404);
    expect((await worker.fetch(new Request("https://doxa.so/"), env)).status).toBe(404);
    expect((await worker.fetch(new Request("https://doxa.so/readText"), env)).status).toBe(404);
  });
});
