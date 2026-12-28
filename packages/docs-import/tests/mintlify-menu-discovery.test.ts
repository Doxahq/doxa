import { describe, expect, it } from "vitest";

import { convertDocs } from "../src";
import { finishSiteFiles, lookupDocsSite, type SiteTextResult } from "../src/site";
import { readMintlifySite } from "../src/site/mintlify/read-site";
import { compiledParagraph, fakeFetcher, mintlifyHtml } from "./mintlify-site-support";

const BASE = "https://acme.com/docs";
type Nav = Record<string, unknown>;

const page = (href: string) => ({ title: `T${href}`, href });
const group = (name: string, ...hrefs: string[]) => ({ group: name, pages: hrefs.map(page) });

/** The full menu: two anchors, the first with three tabs, the third tab with a dropdown of its own two parts. */
const FULL = {
  guides: { tab: "Guides", groups: [group("Start", "/intro", "/setup")] },
  platform: { tab: "Platform", groups: [group("Use", "/platform/a", "/platform/b")] },
  sdk: { tab: "SDK", dropdowns: [{ dropdown: "JS", pages: [page("/sdk/js"), page("/sdk/js/more")] }, { dropdown: "Python", pages: [page("/sdk/py"), page("/sdk/py/more")] }] },
  api: { anchor: "API", pages: [page("/api/one"), page("/api/two")] },
};

/** The menu as the page at `href` shows it: only the parts that hold the page are full, each other part is a stub of its first page. */
function menuOf(href: string): Nav {
  const stub = (part: Nav, label: string, first: string) => ({ [label]: part[label], pages: [page(first)] });
  const has = (part: unknown) => JSON.stringify(part).includes(`"href":"${href}"`);
  const sdk = has(FULL.sdk)
    ? { tab: "SDK", dropdowns: FULL.sdk.dropdowns.map((dropdown) => (has(dropdown) ? dropdown : stub(dropdown, "dropdown", dropdown.pages[0]!.href))) }
    : stub(FULL.sdk, "tab", "/sdk/js");
  const tabs = [has(FULL.guides) ? FULL.guides : stub(FULL.guides, "tab", "/intro"), has(FULL.platform) ? FULL.platform : stub(FULL.platform, "tab", "/platform/a"), sdk];
  return {
    global: { anchors: [{ anchor: "Blog", href: "https://acme.com/blog" }] },
    anchors: [{ anchor: "Docs", tabs }, has(FULL.api) ? FULL.api : stub(FULL.api, "anchor", "/api/one")],
  };
}

const ALL = ["/intro", "/setup", "/platform/a", "/platform/b", "/sdk/js", "/sdk/js/more", "/sdk/py", "/sdk/py/more", "/api/one", "/api/two"];

/** The site at acme.com/docs. `canonicalOrigin` is the origin that its pages name as canonical. */
function site(hrefs: readonly string[], sitemap?: string, canonicalOrigin?: string): Map<string, string> {
  const fake = { deploymentBasePath: "/docs", ...(canonicalOrigin ? { canonicalOrigin } : {}) };
  const pages = new Map(hrefs.map((href) => [`${BASE}${href}`, mintlifyHtml({ pageMetadata: { title: `T${href}`, href }, compiledSource: compiledParagraph(href) }, { nav: menuOf(href), ...fake })]));
  if (sitemap !== undefined) pages.set(`${BASE}/sitemap.xml`, sitemap);
  return pages;
}

function sitemapOf(...hrefs: string[]): string {
  return `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${hrefs.map((href) => `<url><loc>${href.startsWith("http") ? href : `${BASE}${href}`}</loc></url>`).join("")}</urlset>`;
}

async function read(pages: Map<string, string>, maxPages = 100, answers?: Map<string, SiteTextResult>) {
  const fetcher = fakeFetcher(pages, answers);
  const result = await readMintlifySite(`${BASE}/intro`, fetcher, { maxPages });
  return { result, fetcher };
}

describe("Mintlify menu discovery", () => {
  it("reads each collapsed part from one of its pages, also parts found later, in menu order", async () => {
    const { result, fetcher } = await read(site(ALL));
    if (!result.ok) throw new Error(result.message);
    expect(Object.keys(result.site.pageHrefs).map((file) => result.site.pageHrefs[file])).toEqual(ALL);
    const navigation = JSON.parse(result.site.files["docs.json"]!).navigation;
    expect(navigation).toEqual({
      global: { anchors: [{ anchor: "Blog", href: "https://acme.com/blog" }] },
      anchors: [
        {
          anchor: "Docs",
          tabs: [
            { tab: "Guides", groups: [{ group: "Start", pages: ["intro", "setup"] }] },
            { tab: "Platform", groups: [{ group: "Use", pages: ["platform/a", "platform/b"] }] },
            { tab: "SDK", dropdowns: [{ dropdown: "JS", pages: ["sdk/js", "sdk/js/more"] }, { dropdown: "Python", pages: ["sdk/py", "sdk/py/more"] }] },
          ],
        },
        { anchor: "API", pages: ["api/one", "api/two"] },
      ],
    });
    // Round 1 reads the first page of Platform, SDK and API; round 2 the first page of the Python dropdown.
    expect(fetcher.calls.slice(0, 3)).toEqual([[`${BASE}/intro`], [`${BASE}/platform/a`, `${BASE}/sdk/js`, `${BASE}/api/one`], [`${BASE}/sdk/py`]]);
    const fetched = fetcher.calls.flat().filter((url) => !url.endsWith("sitemap.xml"));
    expect(new Set(fetched).size).toBe(fetched.length);
  });

  it("keeps a part as the start page shows it when its page does not answer", async () => {
    const pages = site(ALL.filter((href) => href !== "/api/one"));
    const { result } = await read(pages);
    if (!result.ok) throw new Error(result.message);
    expect(JSON.parse(result.site.files["docs.json"]!).navigation.anchors[1]).toEqual({ anchor: "API", pages: [] });
    expect(result.site.skipped.map(({ detail }) => detail)).toEqual(["/api/one"]);
  });

  it("stops when the site blocks a page of the discovery", async () => {
    const answers = new Map<string, SiteTextResult>([[`${BASE}/sdk/js`, { ok: false, url: `${BASE}/sdk/js`, status: 403, reason: "blocked" }]]);
    const { result } = await read(site(ALL), 100, answers);
    expect(result.ok ? null : result.code).toBe("docs_site_blocked");
  });

  it("counts the pages of the whole menu against the limit", async () => {
    const { result } = await read(site(ALL), 8);
    expect(result).toEqual({ ok: false, code: "site_too_large", message: expect.stringContaining("pages or more") });
  });
});

describe("Mintlify sitemap pages", () => {
  it("copies pages that only the sitemap lists, as files without a menu entry", async () => {
    const pages = site([...ALL, "/hidden", "/hidden/deep"], sitemapOf("/intro", "/hidden", "/hidden/deep/", "https://other.com/docs/x", "https://acme.com/blog/post", "/logo.png"));
    const { result } = await read(pages);
    if (!result.ok) throw new Error(result.message);
    expect(result.site.pageHrefs).toMatchObject({ "hidden.mdx": "/hidden", "hidden/deep.mdx": "/hidden/deep" });
    expect(JSON.stringify(JSON.parse(result.site.files["docs.json"]!).navigation)).not.toContain("hidden");
    const converted = convertDocs({ repository: "acme/docs", path: null, files: finishSiteFiles(result.site, () => null), images: {}, pageHrefs: result.site.pageHrefs });
    if (!converted.ok) throw new Error(converted.message);
    expect(converted.site.pages.map(({ href }) => href)).toEqual(expect.arrayContaining(["/hidden", "/hidden/deep"]));
    const listed = converted.site.sections.flatMap((section) => section.nodes.flatMap((node) => ("href" in node ? [node.href] : [])));
    expect(listed).not.toContain("/hidden");
  });

  it("reads the sitemaps of a sitemap index inside the docs", async () => {
    const index = `<sitemapindex><sitemap><loc>${BASE}/sitemap-1.xml</loc></sitemap><sitemap><loc>https://other.com/sitemap.xml</loc></sitemap></sitemapindex>`;
    const pages = site([...ALL, "/hidden"], index);
    pages.set(`${BASE}/sitemap-1.xml`, sitemapOf("/hidden"));
    const { result, fetcher } = await read(pages);
    if (!result.ok) throw new Error(result.message);
    expect(result.site.pageHrefs["hidden.mdx"]).toBe("/hidden");
    expect(fetcher.calls.flat()).not.toContain("https://other.com/sitemap.xml");
  });

  it("reads the sitemap addresses of the canonical origin as pages of the site, and opens them on the site", async () => {
    const canonical = "https://acme.mintlify.dev";
    const index = `<sitemapindex><sitemap><loc>${canonical}/docs/sitemap-1.xml</loc></sitemap></sitemapindex>`;
    const pages = site([...ALL, "/hidden", "/hidden/two"], index, canonical);
    pages.set(`${BASE}/sitemap-1.xml`, sitemapOf(`${canonical}/docs/hidden`, `${canonical}/docs/hidden/two`, "https://other.com/docs/x"));
    const { result, fetcher } = await read(pages);
    if (!result.ok) throw new Error(result.message);
    expect(result.site.pageHrefs).toMatchObject({ "hidden.mdx": "/hidden", "hidden/two.mdx": "/hidden/two" });
    expect(fetcher.calls.flat().filter((url) => !url.startsWith(`${BASE}/`))).toEqual([]);
  });

  it("drops a sitemap address that opens a page of the menu, without a report line", async () => {
    const pages = site(ALL, sitemapOf("/", "/intro"));
    pages.set(BASE, pages.get(`${BASE}/intro`)!);
    const { result } = await read(pages);
    if (!result.ok) throw new Error(result.message);
    expect(Object.values(result.site.pageHrefs)).toEqual(ALL);
    expect(result.site.skipped).toEqual([]);
  });

  it("counts the sitemap pages against the limit", async () => {
    const { result } = await read(site(ALL, sitemapOf("/h1", "/h2")), 11);
    expect(result).toEqual({ ok: false, code: "site_too_large", message: expect.stringContaining("12 pages") });
  });

  it("reports a sitemap that the site does not let Doxa read", async () => {
    const answers = new Map<string, SiteTextResult>([[`${BASE}/sitemap.xml`, { ok: false, url: `${BASE}/sitemap.xml`, status: null, reason: "robots" }]]);
    const { result } = await read(site(ALL), 100, answers);
    if (!result.ok) throw new Error(result.message);
    expect(result.site.skipped).toEqual([{ sourcePath: "sitemap.xml", href: null, detail: `${BASE}/sitemap.xml`, message: expect.stringContaining("no menu lists") }]);
  });
});

/** A compiled page with one link in a paragraph. */
function compiledLink(...hrefs: string[]): string {
  const links = hrefs.map((href) => `_jsx(_components.a,{href:${JSON.stringify(href)},children:\`L\`})`).join(",");
  return `"use strict";const{jsx:_jsx,jsxs:_jsxs}=arguments[0];function _createMdxContent(props){const _components={a:\`a\`,p:\`p\`,...props.components};return _jsxs(_components.p,{children:[${links}]})}`;
}

describe("Mintlify pages that only links name", () => {
  function linkedSite(links: Record<string, string[]>): Map<string, string> {
    const pages = site(ALL);
    for (const [href, targets] of Object.entries(links)) {
      pages.set(`${BASE}${href}`, mintlifyHtml({ pageMetadata: { title: `T${href}`, href }, compiledSource: compiledLink(...targets) }, { nav: menuOf("/intro"), deploymentBasePath: "/docs" }));
    }
    return pages;
  }

  it("follows links of copied pages to pages in no menu and no sitemap, also from those pages", async () => {
    const pages = linkedSite({ "/intro": ["/secret#top", "https://acme.com/docs/other?x=1", "relative", "https://elsewhere.com/x", "/file.pdf", "/gone"], "/secret": ["/deeper"], "/other": [], "/relative": [], "/deeper": [] });
    const { result } = await read(pages);
    if (!result.ok) throw new Error(result.message);
    expect(Object.values(result.site.pageHrefs).slice(ALL.length)).toEqual(["/secret", "/other", "/relative", "/deeper"]);
    // A link to a page that does not exist is a broken link: the converter reports it, the reader adds nothing.
    expect(result.site.skipped).toEqual([]);
  });

  it("keeps an address that opens another page as a redirect, and copies that page once", async () => {
    const pages = linkedSite({ "/intro": ["/old-guide", "/moved"], "/new-guide": [] });
    // The site sends `/old-guide` to `/new-guide`, a page of no menu, and `/moved` to `/setup`, a page of the menu.
    pages.set(`${BASE}/old-guide`, pages.get(`${BASE}/new-guide`)!);
    pages.set(`${BASE}/moved`, pages.get(`${BASE}/setup`)!);
    const { result } = await read(pages);
    if (!result.ok) throw new Error(result.message);
    expect(Object.values(result.site.pageHrefs).slice(ALL.length)).toEqual(["/new-guide"]);
    expect(JSON.parse(result.site.files["docs.json"]!).redirects).toEqual([
      { source: "/old-guide", destination: "/new-guide" },
      { source: "/moved", destination: "/setup" },
    ]);
    const converted = convertDocs({ repository: "acme/docs", path: null, files: finishSiteFiles(result.site, () => null), images: {}, pageHrefs: result.site.pageHrefs });
    if (!converted.ok) throw new Error(converted.message);
    expect(converted.site.redirects).toEqual(expect.arrayContaining([{ from: "/old-guide", to: "/new-guide" }, { from: "/moved", to: "/setup" }]));
    expect(converted.site.report.brokenLinks.count).toBe(0);
  });

  it("stops at the page limit and reports the linked pages that it left", async () => {
    const pages = linkedSite({ "/intro": ["/l1", "/l2", "/l3"], "/l1": [], "/l2": [], "/l3": [] });
    const { result } = await read(pages, 12);
    if (!result.ok) throw new Error(result.message);
    expect(Object.values(result.site.pageHrefs).slice(ALL.length)).toEqual(["/l1", "/l2"]);
    expect(result.site.skipped).toEqual([{ sourcePath: "docs.json", href: null, detail: "1 linked pages", message: expect.stringContaining("more than 12 pages") }]);
  });
});

describe("Mintlify lookup count", () => {
  it("counts the menu and the sitemap pages with two requests", async () => {
    const fetcher = fakeFetcher(site(ALL, sitemapOf(...ALL, "/hidden")));
    const lookup = await lookupDocsSite(`${BASE}/intro`, fetcher);
    expect(lookup).toMatchObject({ ok: true, tool: "mintlify", pageCount: 11 });
    expect(fetcher.calls).toEqual([[`${BASE}/intro`], [`${BASE}/sitemap.xml`]]);
  });

  it("counts the sitemap pages that the sitemap lists on the canonical origin", async () => {
    const canonical = "https://acme.mintlify.dev";
    const sitemap = sitemapOf(...[...ALL, "/hidden"].map((href) => `${canonical}/docs${href}`), "https://other.com/docs/x");
    const lookup = await lookupDocsSite(`${BASE}/intro`, fakeFetcher(site(ALL, sitemap, canonical)));
    expect(lookup).toMatchObject({ ok: true, tool: "mintlify", pageCount: 11 });
  });

  it("cannot tell without a sitemap when the menu has collapsed parts", async () => {
    const lookup = await lookupDocsSite(`${BASE}/intro`, fakeFetcher(site(ALL)));
    expect(lookup).toMatchObject({ ok: true, pageCount: null });
  });

  it("counts the menu without a sitemap when nothing is collapsed", async () => {
    const html = mintlifyHtml({ pageMetadata: { title: "A", href: "/a" } }, { nav: { groups: [group("G", "/a", "/b", "/c")] }, deploymentBasePath: "/docs" });
    const lookup = await lookupDocsSite(`${BASE}/a`, fakeFetcher(new Map([[`${BASE}/a`, html]])));
    expect(lookup).toMatchObject({ ok: true, pageCount: 3 });
  });
});
