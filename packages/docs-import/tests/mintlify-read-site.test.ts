import { describe, expect, it } from "vitest";

import { convertDocs } from "../src";
import { finishSiteFiles, SITE_READER_BATCH, siteImageToken, type SiteTextResult } from "../src/site";
import { readMintlifySite } from "../src/site/mintlify/read-site";
import { compiledParagraph, fakeFetcher, mintlifyHtml, type FakePage, type FakeSite } from "./mintlify-site-support";

const ORIGIN = "https://acme.com";

function nav(hrefs: readonly string[]): Record<string, unknown> {
  return { tabs: [{ tab: "Guides", groups: [{ group: "Start", pages: hrefs.map((href) => ({ title: `Page ${href}`, href })) }] }] };
}

function site(hrefs: readonly string[], options: Partial<FakeSite> = {}, pageFor: (href: string) => Partial<FakePage> = () => ({})): Map<string, string> {
  const fake: FakeSite = { nav: nav(hrefs), deploymentBasePath: "/docs", ...options };
  const base = `${ORIGIN}${fake.manifestBasePath || fake.deploymentBasePath || ""}`;
  return new Map(
    hrefs.map((href) => [
      `${base}${href}`,
      mintlifyHtml({ pageMetadata: { title: `Page ${href}`, href }, compiledSource: compiledParagraph(`Text of ${href}`), originalFileLocation: `${href.slice(1)}.mdx`, ...pageFor(href) }, fake),
    ]),
  );
}

async function read(pages: Map<string, string>, start = `${ORIGIN}/docs/a`, answers?: Map<string, SiteTextResult>, maxPages = 100) {
  const fetcher = fakeFetcher(pages, answers);
  return { result: await readMintlifySite(start, fetcher, { maxPages }), fetcher };
}

describe("readMintlifySite", () => {
  it("reads every page of the menu below the base path, in batches", async () => {
    const hrefs = Array.from({ length: SITE_READER_BATCH + 3 }, (_, index) => `/p${index}`);
    const { result, fetcher } = await read(site(["/a", ...hrefs]));
    if (!result.ok) throw new Error(result.message);
    expect(fetcher.calls.map((call) => call.length)).toEqual([1, 1, SITE_READER_BATCH, 3]);
    expect(fetcher.calls[1]).toEqual([`${ORIGIN}/docs/sitemap.xml`]);
    expect(fetcher.calls[2]![0]).toBe(`${ORIGIN}/docs/p0`);
    expect(Object.keys(result.site.files)).toHaveLength(hrefs.length + 2);
    expect(result.site.files["a.mdx"]).toBe("---\ntitle: Page /a\n---\n\nText of /a\n");
    expect(result.site.pageHrefs["p3.mdx"]).toBe("/p3");
    expect(result.site).toMatchObject({ tool: "mintlify", imageFolder: "images/doxa-site", imageLinks: "root", skipped: [] });
    expect(JSON.parse(result.site.files["docs.json"]!).navigation.tabs[0].groups[0].pages.slice(0, 2)).toEqual(["a", "p0"]);
  });

  it("finds the base path from the page address when the manifest leaves it empty", async () => {
    const pages = site(["/a"], { deploymentBasePath: "", manifestBasePath: "" });
    const html = pages.get(`${ORIGIN}/a`)!;
    const { result } = await read(new Map([[`${ORIGIN}/guides/a`, html]]), `${ORIGIN}/guides/a`);
    if (!result.ok) throw new Error(result.message);
    expect(result.site.pageHrefs).toEqual({ "a.mdx": "/a" });
  });

  it("fails the whole read when the site blocks a page", async () => {
    const pages = site(["/a", "/b"]);
    const answers = new Map<string, SiteTextResult>([[`${ORIGIN}/docs/b`, { ok: false, url: `${ORIGIN}/docs/b`, status: 403, reason: "blocked" }]]);
    const { result } = await read(pages, undefined, answers);
    expect(result).toEqual({ ok: false, code: "docs_site_blocked", message: expect.stringMatching(/acme\.com.*DoxaImporter.*GitHub link/) });
  });

  it("fails when the start page blocks the reader", async () => {
    const answers = new Map<string, SiteTextResult>([[`${ORIGIN}/docs/a`, { ok: false, url: `${ORIGIN}/docs/a`, status: 429, reason: "blocked" }]]);
    const { result } = await read(new Map(), undefined, answers);
    expect(result.ok ? null : result.code).toBe("docs_site_blocked");
  });

  it("reports a page that is not found and copies the others", async () => {
    const pages = site(["/a", "/b", "/gone"]);
    pages.delete(`${ORIGIN}/docs/gone`);
    const { result } = await read(pages);
    if (!result.ok) throw new Error(result.message);
    expect(Object.keys(result.site.files).sort()).toEqual(["a.mdx", "b.mdx", "docs.json"]);
    expect(result.site.skipped).toEqual([{ sourcePath: "/gone", href: null, detail: "/gone", message: expect.stringContaining("does not exist") }]);
    expect(JSON.parse(result.site.files["docs.json"]!).navigation.tabs[0].groups[0].pages).toEqual(["a", "b"]);
  });

  it("refuses a site with more pages than the limit", async () => {
    const { result, fetcher } = await read(site(["/a", "/b", "/c"]), undefined, undefined, 2);
    expect(result).toEqual({ ok: false, code: "site_too_large", message: expect.stringContaining("3 pages") });
    expect(fetcher.calls).toHaveLength(1);
  });

  it("says when the page is not a Mintlify site", async () => {
    const { result } = await read(new Map([[`${ORIGIN}/docs/a`, "<html><body>Hello</body></html>"]]));
    expect(result.ok ? null : result.code).toBe("docs_not_found");
  });

  it("copies one language and reports the others", async () => {
    const languages = { languages: [{ language: "fr", pages: [{ title: "Accueil", href: "/fr/a" }] }, { language: "en", ...nav(["/a"]) }] };
    const { result } = await read(site(["/a"], { nav: languages }));
    if (!result.ok) throw new Error(result.message);
    expect(result.site.skipped).toEqual([{ sourcePath: "docs.json", href: null, detail: "Language fr", message: expect.stringContaining("one language") }]);
    expect(JSON.parse(result.site.files["docs.json"]!).navigation.languages).toEqual([{ language: "en", tabs: [{ tab: "Guides", groups: [{ group: "Start", pages: ["a"] }] }] }]);
  });

  it("names a page by its file when Mintlify serves the file at the href, else by the href", async () => {
    const pages = site(["/a", "/guide", "/folder"], {}, (href) =>
      href === "/guide" ? { originalFileLocation: "content/intro.mdx" } : href === "/folder" ? { originalFileLocation: "folder/index.mdx" } : {},
    );
    const { result } = await read(pages);
    if (!result.ok) throw new Error(result.message);
    expect(result.site.pageHrefs).toEqual({ "a.mdx": "/a", "guide.mdx": "/guide", "folder/index.mdx": "/folder" });
  });

  it("turns images into tokens and links into the docs into repository links", async () => {
    const compiled = [
      '"use strict";const{jsx:_jsx,jsxs:_jsxs}=arguments[0];',
      "function _createMdxContent(props){const _components={a:`a`,img:`img`,p:`p`,..._provideComponents(),...props.components},{Card}=_components;",
      "return _jsxs(_components.p,{children:[_jsx(_components.a,{href:`https://acme.com/docs/b#x`,children:`B`}),_jsx(_components.a,{href:`/docs/b`,children:`B`}),_jsx(_components.a,{href:`https://other.com/docs/b`,children:`O`}),",
      "_jsx(_components.img,{src:`/images/a.png`,alt:`A`}),_jsx(_components.img,{src:`pic.png`,alt:`P`}),_jsx(_components.img,{src:`https://cdn.com/c.png`,alt:`C`}),_jsx(_components.img,{src:`https://cdn.com/c.png`,alt:`D`})]})}",
    ].join("");
    const pages = site(["/a", "/b"], { docsConfig: { name: "Acme", logo: { light: "https://cdn.com/light.svg", dark: "https://cdn.com/dark.svg" }, favicon: "/favicon.svg" } }, (href) =>
      href === "/a" ? { compiledSource: compiled } : {},
    );
    const { result } = await read(pages);
    if (!result.ok) throw new Error(result.message);
    expect(result.site.images).toEqual([
      `${ORIGIN}/docs/images/a.png`,
      `${ORIGIN}/docs/pic.png`,
      "https://cdn.com/c.png",
      "https://cdn.com/light.svg",
      "https://cdn.com/dark.svg",
      `${ORIGIN}/docs/favicon.svg`,
    ]);
    expect(result.site.files["a.mdx"]).toContain(
      `[B](/b#x)[B](/b)[O](https://other.com/docs/b)![A](${siteImageToken(0)})![P](${siteImageToken(1)})![C](${siteImageToken(2)})![D](${siteImageToken(2)})`,
    );
    const config = JSON.parse(result.site.files["docs.json"]!);
    expect(config).toMatchObject({ logo: { light: siteImageToken(3), dark: siteImageToken(4) }, favicon: siteImageToken(5) });
  });

  it("gives files that the converter reads with the old URL of each page", async () => {
    const pages = site(["/a", "/guide"], {}, (href) => (href === "/guide" ? { originalFileLocation: "content/intro.mdx", pageMetadata: { title: "Intro", sidebarTitle: "Start", href } } : {}));
    const { result } = await read(pages);
    if (!result.ok) throw new Error(result.message);
    const converted = convertDocs({ repository: "acme/docs", path: null, files: finishSiteFiles(result.site, () => null), images: {}, pageHrefs: result.site.pageHrefs });
    if (!converted.ok) throw new Error(converted.message);
    expect(converted.site.pages.map(({ href, title }) => [href, title])).toEqual([["/a", "Page /a"], ["/guide", "Intro"]]);
    expect(converted.site.sections[0]!.nodes).toEqual([{ heading: "Start" }, { title: "Page /a", href: "/a" }, { title: "Page /guide", href: "/guide" }]);
  });
});
