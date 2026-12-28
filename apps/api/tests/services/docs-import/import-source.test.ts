import { describe, expect, it } from "vitest";
import { DocsImportError } from "../../../src/services/docs-import/errors";
import { resolveImportSource, toLookupDto } from "../../../src/services/docs-import/import-source";
import { LookupLimiter } from "../../../src/services/docs-import/lookup-limiter";
import { fakeSiteFetcher, mintlifyPage, type FakeAnswer } from "./fake-site-fetcher";

const resolve = (link: string, pages: Record<string, FakeAnswer>) => {
  const fetcher = fakeSiteFetcher(pages);
  return { fetcher, source: resolveImportSource(link, { client: crypto.randomUUID(), fetcher }).catch((error: unknown) => error) };
};

const GITBOOK_PAGE = '<meta name="generator" content="GitBook (1.2)"/>';
const GITBOOK_INDEX = "# Nuclear\n\n- [Intro](https://docs.acme.com/readme.md)\n- [Guides](https://docs.acme.com/guides/llms.txt)\n  - [Install](https://docs.acme.com/guides/install.md): How to install\n";

describe("resolveImportSource", () => {
  it("opens no page for a GitHub link", async () => {
    const { fetcher, source } = resolve("https://github.com/acme/docs/tree/main/guides", {});
    await expect(source).resolves.toEqual({ kind: "repository", repository: "acme/docs", ref: "main", path: "guides" });
    expect(fetcher.textCalls).toEqual([]);
  });

  it("reads a Mintlify site itself: its tool, name and pages, at the address that answered", async () => {
    const { fetcher, source } = resolve("acme.com/docs", {
      "https://acme.com/docs": { body: mintlifyPage({ href: "/start", name: "Acme", pages: ["/start", "/install"] }), finalUrl: "https://docs.acme.com/Start" },
    });
    await expect(source).resolves.toEqual({
      kind: "site",
      tool: "mintlify",
      siteUrl: "https://docs.acme.com/Start",
      siteName: "Acme",
      pageCount: 2,
      key: "docs.acme.com/start",
    });
    // The page, then the sitemap for the page count: never more than two requests.
    expect(fetcher.textCalls).toEqual([["https://acme.com/docs"], ["https://docs.acme.com/sitemap.xml"]]);
  });

  it("counts the pages of a GitBook site from its llms.txt", async () => {
    const { source } = resolve("https://docs.acme.com", { "https://docs.acme.com/": GITBOOK_PAGE, "https://docs.acme.com/llms.txt": GITBOOK_INDEX });
    await expect(source).resolves.toMatchObject({ kind: "site", tool: "gitbook", siteName: "Nuclear", pageCount: 2, key: "docs.acme.com" });
  });

  it.each<[string, FakeAnswer, string, string]>([
    ["a page that is gone", { fail: "not_found", status: 404 }, "docs_site_unreadable", "docs.acme.com has no page at this address"],
    ["a site that does not answer", { fail: "no_answer" }, "docs_site_unreadable", "docs.acme.com does not open for Doxa"],
    ["a bot challenge", { fail: "blocked", status: 403 }, "docs_site_blocked", "allow DoxaImporter"],
    ["a robots.txt that forbids the reader", { fail: "robots" }, "docs_site_blocked", "allow DoxaImporter"],
    ["a tool that comes later", '<meta name="generator" content="Docusaurus v3.5.2">', "docs_tool_unsupported", "Doxa does not import Docusaurus docs yet"],
    ["another docs tool", "<html>Hello</html>", "docs_tool_unsupported", "not a GitBook or Mintlify site"],
  ])("explains %s", async (_name, answer, code, text) => {
    const error = await resolve("https://docs.acme.com/start", { "https://docs.acme.com/start": answer }).source;
    expect(error).toBeInstanceOf(DocsImportError);
    expect(error).toMatchObject({ code, message: expect.stringContaining(text) });
  });

  it("opens only so many sites for one visitor", async () => {
    const client = crypto.randomUUID();
    const fetcher = fakeSiteFetcher({ "https://docs.acme.com/": mintlifyPage({ href: "/" }) });
    const once = () => resolveImportSource("docs.acme.com", { client, fetcher });
    for (let count = 0; count < 40; count++) await once();
    await expect(once()).rejects.toMatchObject({ code: "preview_limit_reached" });
    // A GitHub link needs no lookup, so it still works.
    await expect(resolveImportSource("acme/docs", { client, fetcher })).resolves.toMatchObject({ repository: "acme/docs" });
  });
});

describe("toLookupDto", () => {
  it("shows a site without its key, and a repository as it is", () => {
    expect(
      toLookupDto({ kind: "site", tool: "gitbook", siteUrl: "https://docs.acme.com/", siteName: null, pageCount: 3, key: "docs.acme.com" }),
    ).toEqual({ kind: "site", tool: "gitbook", siteUrl: "https://docs.acme.com/", siteName: null, pageCount: 3 });
    expect(toLookupDto({ kind: "repository", repository: "acme/docs", ref: null, path: null })).toEqual({
      kind: "repository",
      repository: "acme/docs",
      ref: null,
      path: null,
    });
  });
});

describe("LookupLimiter", () => {
  it("gives a client room again after the window", async () => {
    let time = 0;
    const limiter = new LookupLimiter({ perClient: 1, windowMs: 1_000, maxActive: 5 }, () => time);
    await expect(limiter.run("a", async () => 1)).resolves.toBe(1);
    await expect(limiter.run("a", async () => 2)).resolves.toBeNull();
    await expect(limiter.run("b", async () => 3)).resolves.toBe(3);
    time = 1_001;
    await expect(limiter.run("a", async () => 4)).resolves.toBe(4);
  });

  it("limits the lookups at the same time, and frees the place of a failed one", async () => {
    const limiter = new LookupLimiter({ perClient: 9, windowMs: 1_000, maxActive: 1 });
    let fail: (error: Error) => void = () => undefined;
    const first = limiter.run("a", () => new Promise((_resolve, reject) => (fail = reject)));
    await expect(limiter.run("b", async () => 1)).resolves.toBeNull();
    fail(new Error("gone"));
    await expect(first).rejects.toThrow("gone");
    await expect(limiter.run("b", async () => 1)).resolves.toBe(1);
  });
});
