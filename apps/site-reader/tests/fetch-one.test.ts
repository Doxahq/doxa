import { afterEach, describe, expect, test, vi } from "vitest";

import { ByteBudget } from "../src/byte-budget";
import { fetchOne } from "../src/fetch-one";
import { SITE_READER_USER_AGENT } from "../src/request-headers";
import { cloudflareChallenge, docsPageAboutCaptcha, vercelCheckpoint } from "./support/challenge-pages";
import { NOW, chunkedBody, fakeFetch, fetchDeps, html, textOptions } from "./support/fake-fetch";

/** SECURITY REGRESSION GUARDRAIL: what the site reader sends, follows and refuses. */

const start = new URL("https://docs.acme.com/guide");
const redirect = (location: string, status = 302) => new Response(null, { status, headers: { location, "set-cookie": "s=1" } });

afterEach(() => {
  vi.useRealTimers();
});

describe("requests", () => {
  test("sends a GET with the reader's headers, no cookie, no body, and manual redirects", async () => {
    const site = fakeFetch(() => html("<h1>Guide</h1>"));
    const result = await fetchOne(start, textOptions(), fetchDeps(site.fetch));

    expect(result).toEqual({ ok: true, finalUrl: start.href, contentType: "text/html; charset=utf-8", bytes: new TextEncoder().encode("<h1>Guide</h1>") });
    const [request] = site.requests;
    expect(request!.method).toBe("GET");
    expect(request!.redirect).toBe("manual");
    expect(request!.body).toBeNull();
    expect(request!.headers.get("user-agent")).toBe(SITE_READER_USER_AGENT);
    // HTML first: a site that prefers Markdown for agents would drop its page data.
    expect(request!.headers.get("accept")).toMatch(/^text\/html, application\/xhtml\+xml/);
    expect(request!.headers.get("cookie")).toBeNull();
    expect(request!.headers.get("authorization")).toBeNull();
  });

  test("asks for images that Doxa stores, and never names AVIF", async () => {
    const site = fakeFetch(() => new Response(new Uint8Array([1, 2]), { headers: { "content-type": "image/png" } }));
    await fetchOne(start, textOptions({ kind: "bytes" }), fetchDeps(site.fetch));
    const accept = site.requests[0]!.headers.get("accept");
    expect(accept).toMatch(/^image\/webp, image\/png/);
    // An image CDN sends AVIF when the header names it at all, and Doxa cannot store it.
    expect(accept).not.toContain("avif");
  });

  test("adds the signature headers that sign gives", async () => {
    const site = fakeFetch(() => html("ok"));
    const sign = vi.fn(async (url: URL) => ({ signature: `sig1=:${url.host}:` }));
    await fetchOne(start, textOptions(), fetchDeps(site.fetch, { sign }));
    expect(site.requests[0]!.headers.get("signature")).toBe("sig1=:docs.acme.com:");
  });

  test.each([
    [404, "not_found"],
    [410, "not_found"],
    [401, "blocked"],
    [403, "blocked"],
    [500, "http_error"],
    [204, "http_error"],
    [304, "http_error"],
  ] as const)("maps HTTP %i to %s", async (status, reason) => {
    const site = fakeFetch(() => new Response(null, { status, headers: { "content-type": "text/plain" } }));
    expect(await fetchOne(start, textOptions(), fetchDeps(site.fetch))).toEqual({ ok: false, status, reason });
  });

  test("a network error is no_answer", async () => {
    const site = fakeFetch(() => Promise.reject(new TypeError("Network connection lost.")));
    expect(await fetchOne(start, textOptions(), fetchDeps(site.fetch))).toEqual({ ok: false, status: null, reason: "no_answer" });
  });

  test("stops a request after 15 seconds, body included", async () => {
    vi.useFakeTimers();
    const site = fakeFetch(
      (request) =>
        new Promise<Response>((_resolve, reject) => {
          request.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }),
    );
    const pending = fetchOne(start, textOptions(), fetchDeps(site.fetch));
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await pending).toEqual({ ok: false, status: null, reason: "no_answer" });

    const slowBody = fakeFetch(() => new Response(new ReadableStream({ pull: () => new Promise(() => undefined) })));
    const reading = fetchOne(start, textOptions(), fetchDeps(slowBody.fetch));
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await reading).toEqual({ ok: false, status: 200, reason: "no_answer" });
  });
});

describe("redirects", () => {
  test("follows a redirect and reports the final address", async () => {
    const site = fakeFetch((request) =>
      request.url === start.href ? redirect("/docs/guide", 301) : html("<h1>Moved</h1>"),
    );
    const result = await fetchOne(start, textOptions(), fetchDeps(site.fetch));
    expect(result.ok && result.finalUrl).toBe("https://docs.acme.com/docs/guide");
    expect(site.requests[1]!.headers.get("cookie")).toBeNull();
  });

  test("follows at most five redirects", async () => {
    let hops = 0;
    const chain = (limit: number) =>
      fakeFetch(() => {
        hops += 1;
        return hops <= limit ? redirect(`/step-${hops}`) : html("end");
      });

    hops = 0;
    expect((await fetchOne(start, textOptions(), fetchDeps(chain(5).fetch))).ok).toBe(true);
    hops = 0;
    expect(await fetchOne(start, textOptions(), fetchDeps(chain(6).fetch))).toEqual({ ok: false, status: 302, reason: "no_answer" });
  });

  test.each([
    ["http", "http://docs.acme.com/x"],
    ["the metadata address", "http://169.254.169.254/latest/meta-data/"],
    ["an IP address over https", "https://10.0.0.1/"],
    ["localhost", "https://localhost/admin"],
    ["an internal name", "https://metadata.google.internal/"],
    ["a port", "https://docs.acme.com:8080/"],
    ["credentials", "https://user:pass@docs.acme.com/"],
    ["another scheme", "javascript:alert(1)"],
  ])("does not follow a redirect to %s", async (_name, location) => {
    const site = fakeFetch(() => redirect(location));
    expect(await fetchOne(start, textOptions(), fetchDeps(site.fetch))).toEqual({ ok: false, status: 302, reason: "no_answer" });
    expect(site.requests).toHaveLength(1);
  });

  test("checks robots.txt for every redirect target", async () => {
    const site = fakeFetch(() => redirect("https://other.acme.com/private"));
    const allowedByRobots = vi.fn(async () => false);
    expect(await fetchOne(start, textOptions({ allowedByRobots }), fetchDeps(site.fetch))).toEqual({ ok: false, status: null, reason: "robots" });
    expect(allowedByRobots).toHaveBeenCalledWith(new URL("https://other.acme.com/private"));
    expect(site.requests).toHaveLength(1);
  });

  test("a redirect without Location is http_error", async () => {
    const site = fakeFetch(() => new Response(null, { status: 302 }));
    expect(await fetchOne(start, textOptions(), fetchDeps(site.fetch))).toEqual({ ok: false, status: 302, reason: "http_error" });
  });
});

describe("size limits", () => {
  test("refuses a declared length above the limit without reading", async () => {
    const body = chunkedBody(10, 100);
    const site = fakeFetch(() => new Response(body.stream, { headers: { "content-length": "1001" } }));
    expect(await fetchOne(start, textOptions({ limit: 1000 }), fetchDeps(site.fetch))).toEqual({ ok: false, status: 200, reason: "too_large" });
    expect(body.pulled()).toBeLessThanOrEqual(1);
  });

  test("stops a streamed body at the limit", async () => {
    const body = chunkedBody(100, 100);
    const site = fakeFetch(() => new Response(body.stream));
    expect(await fetchOne(start, textOptions({ limit: 1000 }), fetchDeps(site.fetch))).toEqual({ ok: false, status: 200, reason: "too_large" });
    expect(body.pulled()).toBeLessThan(15);
  });

  test("keeps a body of exactly the limit", async () => {
    const site = fakeFetch(() => new Response(chunkedBody(10, 100).stream));
    const result = await fetchOne(start, textOptions({ limit: 1000 }), fetchDeps(site.fetch));
    expect(result.ok && result.bytes.byteLength).toBe(1000);
  });

  test("shares the call budget, and gives back the bytes of a body it drops", async () => {
    const budget = new ByteBudget(1500);
    const site = fakeFetch(() => new Response(chunkedBody(10, 100).stream));
    const options = textOptions({ budget });
    expect((await fetchOne(start, options, fetchDeps(site.fetch))).ok).toBe(true);
    expect(await fetchOne(start, options, fetchDeps(site.fetch))).toEqual({ ok: false, status: 200, reason: "too_large" });
    expect(budget.take(500)).toBe(true);
  });
});

describe("429 and 503", () => {
  test("waits for Retry-After in seconds, then reads", async () => {
    let calls = 0;
    const site = fakeFetch(() => (++calls === 1 ? new Response("slow down", { status: 429, headers: { "retry-after": "3" } }) : html("ok")));
    const deps = fetchDeps(site.fetch);
    expect((await fetchOne(start, textOptions(), deps)).ok).toBe(true);
    expect(deps.sleep).toHaveBeenCalledWith(3000);
  });

  test("waits for a Retry-After date", async () => {
    let calls = 0;
    const date = new Date(NOW + 5000).toUTCString();
    const site = fakeFetch(() => (++calls === 1 ? new Response("", { status: 503, headers: { "retry-after": date } }) : html("ok")));
    const deps = fetchDeps(site.fetch);
    expect((await fetchOne(start, textOptions(), deps)).ok).toBe(true);
    expect(deps.sleep).toHaveBeenCalledWith(5000);
  });

  test("retries twice at most: then a 429 is blocked and a 503 is http_error", async () => {
    for (const [status, reason] of [[429, "blocked"], [503, "http_error"]] as const) {
      const site = fakeFetch(() => new Response("", { status }));
      const deps = fetchDeps(site.fetch);
      expect(await fetchOne(start, textOptions(), deps)).toEqual({ ok: false, status, reason });
      expect(site.requests).toHaveLength(3);
      expect(deps.sleep.mock.calls).toEqual([[1000], [2000]]);
    }
  });

  test("does not wait more than 10 seconds: a longer Retry-After ends the read", async () => {
    const site = fakeFetch(() => new Response("", { status: 429, headers: { "retry-after": "30" } }));
    const deps = fetchDeps(site.fetch);
    expect(await fetchOne(start, textOptions(), deps)).toEqual({ ok: false, status: 429, reason: "blocked" });
    expect(deps.sleep).not.toHaveBeenCalled();
    expect(site.requests).toHaveLength(1);
  });
});

describe("bot challenges", () => {
  test("a cf-mitigated header is blocked, whatever the status", async () => {
    const site = fakeFetch(() => html("<p>ok</p>", 200, { "cf-mitigated": "challenge" }));
    expect(await fetchOne(start, textOptions(), fetchDeps(site.fetch))).toEqual({ ok: false, status: 200, reason: "blocked" });
  });

  test("a small 200 challenge page is blocked", async () => {
    const site = fakeFetch(() => html(cloudflareChallenge));
    expect(await fetchOne(start, textOptions(), fetchDeps(site.fetch))).toEqual({ ok: false, status: 200, reason: "blocked" });
  });

  test("a 503 or 429 challenge is blocked at once, without a retry", async () => {
    for (const [status, page] of [[503, cloudflareChallenge], [429, vercelCheckpoint]] as const) {
      const site = fakeFetch(() => html(page, status, { "retry-after": "1" }));
      const deps = fetchDeps(site.fetch);
      expect(await fetchOne(start, textOptions(), deps)).toEqual({ ok: false, status, reason: "blocked" });
      expect(deps.sleep).not.toHaveBeenCalled();
    }
  });

  test("a docs page that mentions captchas is read", async () => {
    const site = fakeFetch(() => html(docsPageAboutCaptcha()));
    expect((await fetchOne(start, textOptions(), fetchDeps(site.fetch))).ok).toBe(true);
  });

  test("a 200 page of 64 KB or more is never taken for a challenge", async () => {
    const page = `${cloudflareChallenge}${" ".repeat(64 * 1024)}`;
    const site = fakeFetch(() => html(page));
    expect((await fetchOne(start, textOptions(), fetchDeps(site.fetch))).ok).toBe(true);
  });

  test("robots.txt reads skip the challenge check", async () => {
    const site = fakeFetch(() => html(cloudflareChallenge));
    expect((await fetchOne(start, textOptions({ kind: "robots" }), fetchDeps(site.fetch))).ok).toBe(true);
  });
});
