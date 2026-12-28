import { resolveSiteConfig, type SiteConfigInput } from "@doxahq/site-config";
import { describe, expect, test } from "vitest";
import type { LiveSite } from "../../../src/services/docs-import/live-site";
import { mergeSync } from "../../../src/services/docs-import/sync-merge";
import { hashContent, hashSiteContent, type SiteContent } from "../../../src/services/docs-import/version-files";

type Pages = Record<string, string>;

/** A site whose navigation lists its pages in order. The title of a page is its first word. */
function site(pages: Pages, options: { images?: Pages; config?: SiteConfigInput; nav?: string[] } = {}): SiteContent {
  const titleOf = (href: string) => pages[href]?.split(" ")[0] ?? href;
  return {
    pages: Object.entries(pages).map(([href, content]) => ({ href, title: titleOf(href), content })),
    navigation: {
      sections: [{ slug: "default", label: "Docs", default: true }],
      nodesBySection: new Map([
        ["default", [{ heading: "Start" }, ...(options.nav ?? Object.keys(pages)).map((href) => ({ title: titleOf(href), href }))]],
      ]),
    },
    siteConfig: resolveSiteConfig({ name: "Acme", ...options.config }),
    assets: Object.entries(options.images ?? {}).map(([name, content]) => ({
      path: `assets/${name}`,
      content,
      contentType: "image/png",
    })),
  };
}

async function live({ assets, ...content }: SiteContent): Promise<LiveSite> {
  return {
    siteId: "site",
    slug: "acme",
    versionId: "v1",
    artifactPrefix: "sites/site/versions/v1",
    content,
    assetHashes: Object.fromEntries(await Promise.all(assets.map(async (file) => [file.path, await hashContent(file.content)]))),
  };
}

const merge = async (base: SiteContent, now: SiteContent, next: SiteContent) =>
  mergeSync(await hashSiteContent(base), await live(now), next);

const pageMap = (content: SiteContent | null) =>
  Object.fromEntries((content?.pages ?? []).map((page) => [page.href, page.content]));
const listed = (content: SiteContent | null) =>
  content?.navigation.nodesBySection.get("default")?.flatMap((node) => ("href" in node ? [node.href] : []));

describe("mergeSync", () => {
  test("nothing changed makes no version, also when the editor saved the same settings", async () => {
    const base = site({ "/": "Home", "/a": "A" }, { images: { "a.png": "1" } });
    const result = await merge(base, base, base);
    expect(result.content).toBeNull();
    expect(result.changes).toEqual({ added: 0, updated: 0, removed: 0 });
    expect(result.fileHashes).toEqual(await hashSiteContent(base));
  });

  test("follows the repository for pages that nobody edited", async () => {
    const base = site({ "/": "Home", "/a": "A one", "/old": "Old" });
    const next = site({ "/": "Home", "/a": "A two", "/new": "New" });
    const result = await merge(base, base, next);
    expect(pageMap(result.content)).toEqual({ "/": "Home", "/a": "A two", "/new": "New" });
    expect(listed(result.content)).toEqual(["/", "/a", "/new"]);
    expect(result.changes).toEqual({ added: 1, updated: 1, removed: 1 });
    expect(result.keptPages.count).toBe(0);
  });

  test("keeps an edited page now and on the next sync", async () => {
    const base = site({ "/": "Home", "/a": "A one" });
    const edited = site({ "/": "Home", "/a": "A edited" });
    const next = site({ "/": "Home two", "/a": "A two" });
    const first = await merge(base, edited, next);
    expect(pageMap(first.content)).toEqual({ "/": "Home two", "/a": "A edited" });
    expect(first.keptPages.items.map(({ href }) => href)).toEqual(["/a"]);

    const second = await mergeSync(first.fileHashes, await live(first.content!), next);
    expect(second.content).toBeNull();
    expect(second.keptPages.items.map(({ href }) => href)).toEqual(["/a"]);
  });

  test("keeps an edited page that the repository removed, and it stays in the navigation", async () => {
    const base = site({ "/": "Home", "/a": "A" });
    const edited = site({ "/": "Home", "/a": "A edited" });
    const result = await merge(base, edited, site({ "/": "Home two" }));
    expect(pageMap(result.content)).toEqual({ "/": "Home two", "/a": "A edited" });
    expect(listed(result.content)).toEqual(["/", "/a"]);
  });

  test("does not bring back a page that the team deleted", async () => {
    const base = site({ "/": "Home", "/a": "A" });
    const result = await merge(base, site({ "/": "Home" }), site({ "/": "Home two", "/a": "A two" }));
    expect(pageMap(result.content)).toEqual({ "/": "Home two" });
    expect(listed(result.content)).toEqual(["/"]);
    expect(result.keptPages.items).toMatchObject([{ href: null, detail: "/a" }]);
  });

  test("keeps an edited navigation and adds new pages at its end", async () => {
    const base = site({ "/": "Home", "/a": "A", "/b": "B" });
    const reordered = site({ "/": "Home", "/a": "A", "/b": "B" }, { nav: ["/b", "/", "/a"] });
    const next = site({ "/": "Home", "/new": "New", "/b": "B" });
    const result = await merge(base, reordered, next);
    expect(listed(result.content)).toEqual(["/b", "/", "/new"]);
    const again = await mergeSync(result.fileHashes, await live(result.content!), next);
    expect(again.content).toBeNull();
  });

  test("keeps edited settings and still adds new redirects", async () => {
    const pages = { "/": "Home" };
    const base = site(pages, { config: { redirects: [{ from: "/x", to: "/" }] } });
    const edited = site(pages, { config: { name: "Renamed", redirects: [{ from: "/x", to: "/" }] } });
    const next = site(pages, { config: { redirects: [{ from: "/x", to: "/" }, { from: "/y", to: "/" }] } });
    const result = await merge(base, edited, next);
    expect(result.siteConfig.name).toBe("Renamed");
    expect(result.siteConfig.redirects?.map(({ from }) => from)).toEqual(["/x", "/y"]);
  });

  test("replaces a changed image, drops an unused one, and keeps one that an edited page shows", async () => {
    const images = { "a.png": "1", "b.png": "1", "c.png": "1" };
    const base = site({ "/": "Home", "/a": "A" }, { images });
    const edited = site({ "/": "Home", "/a": "A edited ![](/assets/c.png)" }, { images });
    const result = await merge(base, edited, site({ "/": "Home", "/a": "A" }, { images: { "a.png": "2" } }));
    expect(result.content?.assets.map(({ path }) => path)).toEqual(["assets/a.png"]);
    expect(result.keptAssetPaths).toEqual(["assets/c.png"]);
  });
});
