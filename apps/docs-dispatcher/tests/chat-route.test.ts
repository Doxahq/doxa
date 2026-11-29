import type { DocsDomainResolution } from "@doxahq/contracts";
import { describe, expect, test, vi } from "vitest";

import { handleDocsChatRequest, isDocsChatRequest } from "../src/chat-route";

/** SECURITY REGRESSION GUARDRAIL: who can ask the docs chat, and which site it answers for. */

const resolution = {
  hostname: "acme.doxa.page",
  siteId: "site-1",
  projectId: "project-1",
  projectSlug: "acme",
  publishedVersionId: "version-1",
  artifactPrefix: "sites/site-1/versions/version-1",
  manifestPath: "sites/site-1/versions/version-1/manifest.json",
  accessPolicy: "public",
  renderTarget: "production",
} as unknown as DocsDomainResolution;

const ORIGIN = "https://acme.doxa.page";

function chatRequest(init: RequestInit & { headers?: Record<string, string> } = {}): Request {
  return new Request(`${ORIGIN}/__doxa/chat`, {
    method: "POST",
    body: '{"messages":[{"role":"user","content":"How do I install it?"}],"siteId":"other-site"}',
    ...init,
    headers: {
      "content-type": "application/vnd.doxa.chat+json",
      "sec-fetch-site": "same-origin",
      origin: ORIGIN,
      "cf-connecting-ip": "203.0.113.9",
      ...init.headers,
    },
  });
}

function setup(options: {
  features?: Record<string, unknown>;
  resolution?: Partial<DocsDomainResolution> | null;
  clientLimited?: boolean;
  siteLimited?: boolean;
  noChatBinding?: boolean;
} = {}) {
  const answer = vi.fn(async () => new Response("data: {}\n\n", { headers: { "content-type": "text/event-stream" } }));
  const clientLimit = vi.fn(async () => ({ success: !options.clientLimited }));
  const siteLimit = vi.fn(async () => ({ success: !options.siteLimited }));
  const runtime = { request: vi.fn(async () => ({ ok: true as const, data: options.features ?? { ai: { chat: true } } })) };
  const deps = {
    resolveHost: vi.fn(async () => (options.resolution === null ? null : { ...resolution, ...options.resolution })),
    runtime,
    env: {
      ...(options.noChatBinding ? {} : { DOCS_CHAT: { answer } }),
      DOCS_CHAT_CLIENT: { limit: clientLimit } as unknown as RateLimit,
      DOCS_CHAT_SITE: { limit: siteLimit } as unknown as RateLimit,
    },
  };
  return { deps, answer, clientLimit, siteLimit, runtime };
}

describe("isDocsChatRequest", () => {
  test("matches only the chat path", () => {
    expect(isDocsChatRequest(new Request(`${ORIGIN}/__doxa/chat`))).toBe(true);
    expect(isDocsChatRequest(new Request(`${ORIGIN}/__doxa/chat/x`))).toBe(false);
    expect(isDocsChatRequest(new Request(`${ORIGIN}/guides`))).toBe(false);
  });
});

describe("handleDocsChatRequest", () => {
  test("sends the question with a context made from the resolved host", async () => {
    const { deps, answer } = setup();
    const response = await handleDocsChatRequest(chatRequest(), deps);

    expect(response.headers.get("content-type")).toBe("text/event-stream");
    expect(answer).toHaveBeenCalledTimes(1);
    const [, context] = answer.mock.calls[0] as unknown as [ReadableStream, Record<string, string>];
    // The body's "siteId" never becomes the context.
    expect(context).toEqual({ siteId: "site-1", versionId: "version-1", hostname: "acme.doxa.page", clientKey: "203.0.113.9" });
  });

  test("refuses a call from another site in the reader's browser", async () => {
    const { deps, answer } = setup();
    const crossSite: Record<string, string>[] = [
      { "sec-fetch-site": "same-site" },
      { origin: "https://evil.doxa.page" },
      { "sec-fetch-site": "cross-site" },
    ];
    for (const headers of crossSite) {
      const response = await handleDocsChatRequest(chatRequest({ headers }), deps);
      expect(response.status).toBe(403);
    }
    expect(answer).not.toHaveBeenCalled();
  });

  test("refuses a simple content type, so a form cannot post without a preflight", async () => {
    const { deps } = setup();
    const response = await handleDocsChatRequest(chatRequest({ headers: { "content-type": "text/plain" } }), deps);
    expect(response.status).toBe(415);
  });

  test("refuses other methods and a body over the limit", async () => {
    const { deps } = setup();
    expect((await handleDocsChatRequest(new Request(`${ORIGIN}/__doxa/chat`), deps)).status).toBe(405);
    const big = await handleDocsChatRequest(chatRequest({ headers: { "content-length": String(1024 * 1024) } }), deps);
    expect(big.status).toBe(413);
  });

  test.each([
    ["private docs", { accessPolicy: "authenticated" }],
    ["a preview", { renderTarget: "preview" }],
    ["a generation snapshot", { renderTarget: "generation_snapshot" }],
  ])("gives no chat to %s", async (_label, overrides) => {
    const { deps, answer } = setup({ resolution: overrides as Partial<DocsDomainResolution> });
    const response = await handleDocsChatRequest(chatRequest(), deps);
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ code: "chat_off" });
    expect(answer).not.toHaveBeenCalled();
  });

  test("never calls the API for a site that turned chat off, an unknown host or a missing binding", async () => {
    for (const options of [{ features: { ai: { chat: false } } }, { resolution: null }, { noChatBinding: true }]) {
      const { deps, answer } = setup(options);
      expect((await handleDocsChatRequest(chatRequest(), deps)).status).toBe(403);
      expect(answer).not.toHaveBeenCalled();
    }
  });

  test("limits each client and each site", async () => {
    for (const options of [{ clientLimited: true }, { siteLimited: true }]) {
      const { deps, answer } = setup(options);
      const response = await handleDocsChatRequest(chatRequest(), deps);
      expect(response.status).toBe(429);
      expect(response.headers.get("retry-after")).toBe("60");
      await expect(response.json()).resolves.toMatchObject({ code: "rate_limited" });
      expect(answer).not.toHaveBeenCalled();
    }
  });

  test("keys an IPv6 client by its /64", async () => {
    const { deps, clientLimit, siteLimit } = setup();
    await handleDocsChatRequest(chatRequest({ headers: { "cf-connecting-ip": "2001:db8:1:2:3:4:5:6" } }), deps);
    expect(clientLimit).toHaveBeenCalledWith({ key: "2001:db8:1:2::/64" });
    expect(siteLimit).toHaveBeenCalledWith({ key: "site-1" });
  });
});
