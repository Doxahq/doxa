import { describe, expect, test, vi } from "vitest";

import {
  createProxyHealthResponse,
  proxyVisitorKey,
  toInnerRequest,
  withPublicLocation,
  type SubpathResolution,
} from "../src/proxy-host";
import { serveProxyStaticFile } from "../src/proxy-static-files";
import { limitProxyHostRequest } from "../src/request-limit";

const PROXY_ORIGIN = "https://acme--proxy.doxa.page";

const resolution: SubpathResolution = {
  siteId: "site-1",
  projectId: "project-1",
  projectSlug: "acme",
  publishedVersionId: "version-1",
  artifactPrefix: "artifacts/v1",
  manifestPath: "artifacts/v1/manifest.json",
  accessPolicy: "public",
  hostname: "acme--proxy.doxa.page",
  domainKind: "subpath",
  renderTarget: "production",
  publicUrl: "https://example.com/docs",
};

describe("route check of a proxy host", () => {
  test("names the proxy host and the base path that arrived", () => {
    const response = createProxyHealthResponse(
      new Request(`${PROXY_ORIGIN}/docs/.well-known/doxa-health`, { method: "HEAD" }),
    );

    expect(response?.status).toBe(204);
    expect(response?.headers.get("x-doxa-renderer-health")).toBe("ok");
    expect(response?.headers.get("x-doxa-proxy-target")).toBe("acme--proxy.doxa.page/docs");
  });

  test("shows that the customer's proxy removed the base path", () => {
    const response = createProxyHealthResponse(new Request(`${PROXY_ORIGIN}/.well-known/doxa-health`));
    expect(response?.headers.get("x-doxa-proxy-target")).toBe("acme--proxy.doxa.page");
  });

  test("does not answer for a page, or echo a path that is no base path", () => {
    expect(createProxyHealthResponse(new Request(`${PROXY_ORIGIN}/docs/guide`))).toBeNull();
    expect(
      createProxyHealthResponse(new Request(`${PROXY_ORIGIN}/a%0d%0ab/.well-known/doxa-health`)),
    ).toBeNull();
  });
});

describe("inner request", () => {
  test("loses the base path and keeps the query, method and body", async () => {
    const inner = toInnerRequest(
      new Request(`${PROXY_ORIGIN}/docs/__doxa/chat?a=1`, { method: "POST", body: "question" }),
      resolution,
    );

    expect(inner?.url).toBe(`${PROXY_ORIGIN}/__doxa/chat?a=1`);
    expect(inner?.method).toBe("POST");
    expect(await inner?.text()).toBe("question");
  });

  test.each([
    ["/docs", "/"],
    ["/docs/", "/"],
    ["/docs/docs/guide", "/docs/guide"],
  ])("maps %s to %s", (publicPath, innerPath) => {
    const inner = toInnerRequest(new Request(`${PROXY_ORIGIN}${publicPath}`), resolution);
    expect(new URL(inner!.url).pathname).toBe(innerPath);
  });

  test.each(["/", "/guide", "/docs-old"])("has nothing for %s, outside the subpath", (path) => {
    expect(toInnerRequest(new Request(`${PROXY_ORIGIN}${path}`), resolution)).toBeNull();
  });

  /** SECURITY: the same-origin checks of chat and "Try it" must stay exact. */
  test("translates only the public origin of this site", () => {
    const originFor = (origin: string) =>
      toInnerRequest(
        new Request(`${PROXY_ORIGIN}/docs/__doxa/chat`, { method: "POST", headers: { origin } }),
        resolution,
      )?.headers.get("origin");

    expect(originFor("https://example.com")).toBe(PROXY_ORIGIN);
    expect(originFor("https://evil.example")).toBe("https://evil.example");
    expect(originFor("https://sub.example.com")).toBe("https://sub.example.com");
  });

  test("carries the visitor's address, not the address of the customer's proxy", () => {
    const ipFor = (headers: Record<string, string>) =>
      toInnerRequest(new Request(`${PROXY_ORIGIN}/docs`, { headers }), resolution)?.headers.get("cf-connecting-ip");

    expect(ipFor({ "cf-connecting-ip": "2a06:98c0:3600::103", "x-forwarded-for": "203.0.113.9, 198.51.100.1" })).toBe(
      "203.0.113.9",
    );
    expect(ipFor({ "cf-connecting-ip": "198.51.100.1" })).toBe("198.51.100.1");
    expect(ipFor({ "cf-connecting-ip": "198.51.100.1", "x-forwarded-for": "<script>" })).toBe("198.51.100.1");
  });
});

describe("redirects of a subpath site", () => {
  const inner = new Request(`${PROXY_ORIGIN}/old?x=1`);
  const locationOf = (location: string) =>
    withPublicLocation(new Response(null, { status: 308, headers: { location } }), inner, resolution).headers.get(
      "location",
    );

  test("point to the public address, for an absolute and a relative target", () => {
    expect(locationOf(`${PROXY_ORIGIN}/guide?x=1`)).toBe("https://example.com/docs/guide?x=1");
    expect(locationOf("/guide#install")).toBe("https://example.com/docs/guide#install");
    expect(locationOf("/")).toBe("https://example.com/docs");
  });

  test("stay when they name another host, such as the renderer's public ones", () => {
    expect(locationOf("https://example.com/docs/guide")).toBe("https://example.com/docs/guide");
    expect(locationOf("https://github.com/acme")).toBe("https://github.com/acme");
  });

  test("a response without a redirect stays the same object", () => {
    const page = new Response("page");
    expect(withPublicLocation(page, inner, resolution)).toBe(page);
  });
});

describe("static files of a subpath site", () => {
  const assets = (files: Record<string, string>) => ({
    fetch: vi.fn(async (input: RequestInfo | URL) => {
      const body = files[new URL(new Request(input).url).pathname];
      return body === undefined
        ? new Response(null, { status: 404 })
        : new Response(body, { headers: { "strict-transport-security": "max-age=86400", "cache-control": "max-age=0" } });
    }),
  });

  test("hashed files stay in the browser, and never carry our HSTS", async () => {
    const response = await serveProxyStaticFile(
      new Request(`${PROXY_ORIGIN}/assets/index-AbCd1234.js`),
      assets({ "/assets/index-AbCd1234.js": "js" }),
    );

    expect(await response?.text()).toBe("js");
    expect(response?.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(response?.headers.has("strict-transport-security")).toBe(false);
  });

  test("a file without a hash keeps the cache rule of the file host", async () => {
    const response = await serveProxyStaticFile(
      new Request(`${PROXY_ORIGIN}/favicon.svg`),
      assets({ "/favicon.svg": "<svg/>" }),
    );
    expect(response?.headers.get("cache-control")).toBe("max-age=0");
  });

  test("a page, a miss and a POST continue to the gateway", async () => {
    const files = assets({});
    expect(await serveProxyStaticFile(new Request(`${PROXY_ORIGIN}/guide`), files)).toBeNull();
    expect(await serveProxyStaticFile(new Request(`${PROXY_ORIGIN}/guides/v1.2`), files)).toBeNull();
    expect(files.fetch).not.toHaveBeenCalled();
    expect(await serveProxyStaticFile(new Request(`${PROXY_ORIGIN}/assets/diagram.png`), files)).toBeNull();
    expect(
      await serveProxyStaticFile(new Request(`${PROXY_ORIGIN}/a.js`, { method: "POST" }), files),
    ).toBeNull();
  });
});

/** SECURITY REGRESSION GUARDRAIL (SEC-007), for proxied visitors. */
describe("limits of a proxy host", () => {
  const limiter = (success: boolean) => ({ limit: vi.fn(async () => ({ success })) });
  const request = new Request(`${PROXY_ORIGIN}/docs/guide`, {
    headers: { "cf-connecting-ip": "2a06:98c0:3600::103", "x-forwarded-for": "203.0.113.9" },
  });

  test("count per visitor of this site, and per site", async () => {
    const visitor = limiter(true);
    const site = limiter(true);

    expect(
      await limitProxyHostRequest(request, {
        DOCS_REQUEST_LIMITER: visitor as never,
        DOCS_PROXY_SITE_LIMITER: site as never,
      }),
    ).toBeNull();
    expect(visitor.limit).toHaveBeenCalledWith({ key: "acme--proxy.doxa.page|203.0.113.9" });
    expect(site.limit).toHaveBeenCalledWith({ key: "acme--proxy.doxa.page" });
  });

  test("a client that forges its address still meets the site limit", async () => {
    const response = await limitProxyHostRequest(request, {
      DOCS_REQUEST_LIMITER: limiter(true) as never,
      DOCS_PROXY_SITE_LIMITER: limiter(false) as never,
    });
    expect(response?.status).toBe(429);
  });

  test("two sites behind one proxy address have separate keys", () => {
    const other = new Request("https://other--proxy.doxa.page/docs", { headers: request.headers });
    expect(proxyVisitorKey(other)).not.toBe(proxyVisitorKey(request));
  });
});
