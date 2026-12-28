import { describe, expect, it, vi } from "vitest";
import { answeredAddress, possibleAddresses } from "../../../src/services/docs-import/docs-address";
import type { LivePage } from "../../../src/services/docs-import/live-page-fetch";
import { readLivePaths } from "../../../src/services/docs-import/live-sitemap";

describe("the start of the docs", () => {
  const paths = ["/", "/start", "/guides/start", "/guides/one two"];
  const bases = (url: string) => possibleAddresses(url, paths).map(({ basePath }) => basePath);

  it("takes what stands before the path of a known page", () => {
    expect(bases("https://acme.com/docs/guides/start")[0]).toBe("/docs");
    expect(bases("https://acme.com/en/docs/guides/one%20two/")[0]).toBe("/en/docs");
    expect(bases("https://docs.acme.com/start")[0]).toBe("");
  });

  it("tries the whole path, the root and /docs for any other page", () => {
    expect(bases("https://acme.com/handbook")).toEqual(["/handbook", "", "/docs"]);
    expect(bases("https://docs.acme.com/")).toEqual(["", "/docs"]);
    // `/restart` does not end with the page `/start`.
    expect(bases("https://docs.acme.com/restart")[0]).toBe("/restart");
  });

  it("follows the site to another host and another start", () => {
    const old = { origin: "https://acme.co", basePath: "/docs" };
    expect(answeredAddress(old, "/start", "https://acme.com/en/docs/start")).toEqual({ origin: "https://acme.com", basePath: "/en/docs" });
    expect(answeredAddress(old, "/start", "https://acme.co/docs/begin")).toEqual(old);
    expect(answeredAddress(old, "/", "https://docs.acme.com/")).toEqual({ origin: "https://docs.acme.com", basePath: "" });
  });
});

describe("readLivePaths", () => {
  const site = (files: Record<string, string>) => async (url: string): Promise<LivePage> =>
    url in files ? { ok: true, url, body: files[url]! } : { ok: false, status: 404 };
  const urls = (...list: string[]) => `<urlset>${list.map((url) => `<url><loc>${url}</loc></url>`).join("\n")}</urlset>`;

  it("reads the index of GitBook, and leaves out what is not in the docs", async () => {
    const files = {
      "https://acme.com/docs/sitemap.xml":
        "<sitemapindex><sitemap><loc>https://acme.com/docs/sitemap-pages.xml</loc></sitemap><sitemap><loc>https://evil.example.com/x.xml</loc></sitemap></sitemapindex>",
      "https://acme.com/docs/sitemap-pages.xml": urls("https://acme.com/docs", "https://acme.com/docs/a%20b/", "https://acme.com/blog", "https://acme.com/docs2", "https://other.com/docs/x"),
    };
    const fetchPage = vi.fn(site(files));
    await expect(readLivePaths({ origin: "https://acme.com", basePath: "/docs" }, fetchPage)).resolves.toEqual(["/", "/a b"]);
    expect(fetchPage.mock.calls.flat()).not.toContain("https://evil.example.com/x.xml");
  });

  it("takes the sitemap of the whole site when the docs have none", async () => {
    const files = { "https://acme.com/sitemap.xml": urls("https://acme.com/", "https://acme.com/docs/a?x=1&amp;y=2") };
    await expect(readLivePaths({ origin: "https://acme.com", basePath: "/docs" }, site(files))).resolves.toEqual(["/a"]);
    await expect(readLivePaths({ origin: "https://acme.com", basePath: "/docs" }, site({}))).resolves.toBeNull();
  });
});
