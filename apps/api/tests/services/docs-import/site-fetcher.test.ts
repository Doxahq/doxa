import type { SiteBytesResult, SiteReaderRpc, SiteTextResult } from "@doxahq/docs-import/site";
import { describe, expect, it, vi } from "vitest";
import { livePageReader, siteFetcherOf } from "../../../src/services/docs-import/site-fetcher";

const text = (url: string): SiteTextResult => ({ ok: true, url, finalUrl: `${url}/`, contentType: "text/html", body: url });
const bytes = (url: string, fits = true): SiteBytesResult =>
  fits ? { ok: true, url, finalUrl: url, contentType: null, bytes: new Uint8Array([1]) } : { ok: false, url, status: null, reason: "too_large" };

type ReadText = SiteReaderRpc["readText"];
type ReadBytes = SiteReaderRpc["readBytes"];

function reader(overrides: { readText?: ReadText; readBytes?: ReadBytes } = {}) {
  return {
    readText: vi.fn<ReadText>(overrides.readText ?? (async (urls) => urls.map(text))),
    readBytes: vi.fn<ReadBytes>(overrides.readBytes ?? (async (urls) => urls.map((url) => bytes(url)))),
  };
}

describe("siteFetcherOf", () => {
  it("sends at most 16 addresses a call, and keeps their order", async () => {
    const worker = reader();
    const urls = Array.from({ length: 40 }, (_, index) => `https://docs.acme.com/${index}`);
    const results = await siteFetcherOf({ SITE_READER: worker }).text(urls);
    expect(results.map((result) => result.url)).toEqual(urls);
    expect(worker.readText.mock.calls.map(([batch]) => batch.length)).toEqual([16, 16, 8]);
  });

  it("asks again for one image alone when the batch was too large for one call", async () => {
    const worker = reader({
      readBytes: async (urls) => urls.map((url) => bytes(url, urls.length === 1)),
    });
    const results = await siteFetcherOf({ SITE_READER: worker }).bytes(["https://a.co/1.png", "https://a.co/2.png"]);
    expect(results.every((result) => result.ok)).toBe(true);
    expect(worker.readBytes).toHaveBeenCalledTimes(3);
  });

  it("refuses an answer with another number of results", async () => {
    const worker = reader({ readText: async () => [] });
    await expect(siteFetcherOf({ SITE_READER: worker }).text(["https://a.co"])).rejects.toThrow("another number");
  });

  it("never reads a site without the Worker, also not with a direct fetch", async () => {
    const direct = vi.spyOn(globalThis, "fetch");
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(siteFetcherOf({}).text(["https://docs.acme.com"])).rejects.toMatchObject({ code: "docs_site_unreadable" });
    expect(direct).not.toHaveBeenCalled();
    direct.mockRestore();
    error.mockRestore();
  });
});

describe("livePageReader", () => {
  it("gives the comparison the address that answered, or the status", async () => {
    const page = livePageReader(siteFetcherOf({ SITE_READER: reader() }));
    await expect(page("https://docs.acme.com/a")).resolves.toEqual({ ok: true, url: "https://docs.acme.com/a/", body: "https://docs.acme.com/a" });
    const missing = livePageReader(
      siteFetcherOf({ SITE_READER: reader({ readText: async (urls) => urls.map((url): SiteTextResult => ({ ok: false, url, status: 404, reason: "not_found" })) }) }),
    );
    await expect(missing("https://docs.acme.com/b")).resolves.toEqual({ ok: false, status: 404 });
  });
});
