import { afterEach, describe, expect, test, vi } from "vitest";

vi.mock("cloudflare:workers", () => ({
  WorkerEntrypoint: class {
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
  },
  DurableObject: class {
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
  },
}));

import { DOCS_CHAT_CONTENT_TYPE } from "@doxahq/contracts/docs-chat";

import type { HtmlCacheProps } from "../src/cache-policy";
import worker from "../src/index";

/** Docs on a subpath (`https://example.com/docs`), through the real gateway order. */

const PROXY_ORIGIN = "https://acme--proxy.doxa.page";
const PUBLIC_URL = "https://example.com/docs";
const resolution = {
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
  publicUrl: PUBLIC_URL,
  searchProvider: "typesense",
  searchIndexKey: `s_${"a".repeat(32)}_${"b".repeat(32)}_${"c".repeat(32)}`,
};

function makeGateway(
  options: { resolution?: unknown; html?: () => Response; env?: object } = {},
) {
  const htmlCalls: Array<{ props: HtmlCacheProps; url: string; redirect: string }> = [];
  const resolve = vi.fn(async () =>
    Response.json("resolution" in options ? options.resolution : resolution),
  );
  const chat = { answer: vi.fn(async () => new Response("answer")) };
  const env = {
    DOXA_DOCS_BASE_DOMAIN: "doxa.page",
    DOXA_PROD_DYNAMIC_RENDERER_MODE: "all",
    DOXA_PROD_HTTPS_REDIRECT_MODE: "on",
    DOXA_PROD_SEARCH_MODE: "on",
    DOXA_RENDERER_BUILD_ID: "build-1",
    SEARCH_GATEWAY_ORIGIN: "https://search.example",
    DOCS_RUNTIME: { request: vi.fn(async () => ({ ok: true, data: { ai: { chat: true } } })) },
    SHARED_RENDERER: { fetch: vi.fn(async () => new Response("shared")) },
    DOCS_CHAT: chat,
    ASSETS: {
      fetch: vi.fn(async (request: Request) =>
        new URL(request.url).pathname === "/assets/index-AbCd1234.js"
          ? new Response("js")
          : new Response(null, { status: 404 }),
      ),
    },
    ...options.env,
  };
  const ctx = {
    exports: {
      DocsHostCache: () => ({ fetch: resolve }),
      DocsHtmlCache: ({ props }: { props: HtmlCacheProps }) => ({
        fetch: async (request: Request) => {
          htmlCalls.push({ props, url: request.url, redirect: request.redirect });
          return options.html?.() ?? new Response("page", { headers: { "content-type": "text/plain" } });
        },
      }),
    },
    waitUntil: vi.fn(),
  };
  const call = (path: string, init: RequestInit = {}) =>
    worker.fetch(new Request(`${PROXY_ORIGIN}${path}`, init), env as never, ctx as never);
  return { call, chat, env, htmlCalls, resolve };
}

const PAGE = { headers: { accept: "text/html" } };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("a proxy host in the gateway", () => {
  test("serves the page of the inner path, with the public URL in the cache key", async () => {
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    const gateway = makeGateway();
    const response = await gateway.call("/docs/guide", PAGE);

    expect(await response.text()).toBe("page");
    expect(gateway.htmlCalls).toHaveLength(1);
    expect(gateway.htmlCalls[0]!.url).toBe(`${PROXY_ORIGIN}/guide`);
    expect(gateway.htmlCalls[0]!.props.resolution.publicUrl).toBe(PUBLIC_URL);
  });

  test("resolves the host once for a page", async () => {
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    const gateway = makeGateway();
    await gateway.call("/docs/guide", PAGE);
    expect(gateway.resolve).toHaveBeenCalledTimes(1);
  });

  test("never sends HSTS or noindex, which would reach the customer's whole site", async () => {
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    const gateway = makeGateway();
    for (const path of ["/docs/guide", "/docs/assets/index-AbCd1234.js", "/elsewhere"]) {
      const response = await gateway.call(path, PAGE);
      expect(response.headers.has("strict-transport-security")).toBe(false);
      expect(response.headers.has("x-robots-tag")).toBe(false);
    }
  });

  test("a redirect of the site points to the public address", async () => {
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    const gateway = makeGateway({
      html: () => new Response(null, { status: 308, headers: { location: `${PROXY_ORIGIN}/guide` } }),
    });
    const response = await gateway.call("/docs/old", PAGE);

    expect(response.status).toBe(308);
    expect(response.headers.get("location")).toBe("https://example.com/docs/guide");
    // Followed inside, it would call the cache with the customer's hostname.
    expect(gateway.htmlCalls[0]!.redirect).toBe("manual");
  });

  test("serves client files below the base path", async () => {
    const gateway = makeGateway();
    const response = await gateway.call("/docs/assets/index-AbCd1234.js");
    expect(await response.text()).toBe("js");
    expect(response.headers.get("cache-control")).toContain("immutable");
  });

  test("answers the route check before any lookup or limit", async () => {
    const limiter = { limit: vi.fn(async () => ({ success: false })) };
    const gateway = makeGateway({ resolution: null, env: { DOCS_REQUEST_LIMITER: limiter } });
    const response = await gateway.call("/docs/.well-known/doxa-health", { method: "HEAD" });

    expect(response.status).toBe(204);
    expect(response.headers.get("x-doxa-proxy-target")).toBe("acme--proxy.doxa.page/docs");
    expect(gateway.resolve).not.toHaveBeenCalled();
  });

  test.each([
    ["a path outside the subpath", "/guide", resolution],
    ["a subpath that did not pass its check", "/docs/guide", null],
    ["a resolution without a public URL", "/docs/guide", { ...resolution, publicUrl: undefined }],
  ])("answers 404 for %s, with no render", async (_name, path, hostResolution) => {
    const gateway = makeGateway({ resolution: hostResolution });
    const response = await gateway.call(path, PAGE);

    expect(response.status).toBe(404);
    expect(gateway.htmlCalls).toHaveLength(0);
    expect(gateway.env.SHARED_RENDERER.fetch).not.toHaveBeenCalled();
  });

  test("answers 503 when the lookup fails, because only the lookup knows the base path", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const gateway = makeGateway();
    gateway.resolve.mockRejectedValue(new Error("resolver down"));
    const response = await gateway.call("/docs/guide", PAGE);

    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(logged).toHaveBeenCalledOnce();
  });

  test("chat accepts the public origin only, and limits by visitor", async () => {
    const client = { limit: vi.fn(async () => ({ success: true })) };
    const gateway = makeGateway({ env: { DOCS_CHAT_CLIENT: client } });
    const ask = (origin: string) =>
      gateway.call("/docs/__doxa/chat", {
        method: "POST",
        body: "{}",
        headers: {
          "content-type": DOCS_CHAT_CONTENT_TYPE,
          "sec-fetch-site": "same-origin",
          "cf-connecting-ip": "2a06:98c0:3600::103",
          "x-forwarded-for": "203.0.113.9",
          origin,
        },
      });

    expect(await (await ask("https://example.com")).text()).toBe("answer");
    expect(client.limit).toHaveBeenCalledWith({ key: "203.0.113.9" });
    expect((await ask("https://evil.example")).status).toBe(403);
    expect(gateway.chat.answer).toHaveBeenCalledTimes(1);
  });

  test("search runs in the browser, because the gateway cannot find the site", async () => {
    vi.stubGlobal("caches", { default: {} });
    const response = await makeGateway().call("/docs/_doxa/search/v1/config");
    expect(await response.json()).toMatchObject({ mode: "browser" });
  });

  test("the shared renderer learns the public URL from the dispatcher only", async () => {
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    const gateway = makeGateway({ env: { DOXA_PROD_DYNAMIC_RENDERER_MODE: "off" } });
    await gateway.call("/docs/guide", {
      headers: { accept: "text/html", "x-doxa-internal-site-url": "https://evil.example/x" },
    });

    const [request] = gateway.env.SHARED_RENDERER.fetch.mock.calls[0] as unknown as [Request];
    expect(request.headers.get("x-doxa-internal-site-url")).toBe(PUBLIC_URL);
    expect(new URL(request.url).pathname).toBe("/guide");
  });
});
