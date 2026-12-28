import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { convertDocs, type ConvertedSite } from "../src";
import { finishSiteFiles, readGitbookSite, type SiteFiles } from "../src/site";
import { FakeSiteFetcher, type FakePage } from "./gitbook-fake-fetcher";

/**
 * Part of https://docs.nuclearplayer.com (27 Dec 2026) and of its repository
 * nukeop/nuclear (`packages/docs`): the same pages, once as the live `.md`
 * copies with `llms.txt`, once as the repository files.
 */
const FIXTURE = fileURLToPath(new URL("./fixtures/gitbook-nuclear/", import.meta.url));
const SPACE = "https://docs.nuclearplayer.com/nuclear/";

function readTree(folder: string): Record<string, string> {
  const files: Record<string, string> = {};
  const walk = (path: string) => {
    for (const name of readdirSync(path)) {
      const child = join(path, name);
      if (statSync(child).isDirectory()) walk(child);
      else files[relative(folder, child)] = readFileSync(child, "utf8");
    }
  };
  walk(folder);
  return files;
}

/** The image names of the repository, from the GitBook upload address: `…%2Fuploads%2Fgit-blob-…%2Fshot.png?alt=media`. */
const imageName = (url: string) => decodeURIComponent(new URL(url).pathname).split("/").at(-1)!;

function fromRepository(): ConvertedSite {
  const files = readTree(join(FIXTURE, "repo"));
  const images = Object.fromEntries(
    [...Object.values(files).join("\n").matchAll(/\.gitbook\/assets\/([\w.-]+)/g)].map(([, name]) => [`.gitbook/assets/${name}`, 1_000]),
  );
  const result = convertDocs({ repository: "nukeop/nuclear", path: null, files, images });
  if (!result.ok) throw new Error(result.message);
  return result.site;
}

async function readLiveSite(): Promise<{ site: SiteFiles; fetcher: FakeSiteFetcher }> {
  const pages: Record<string, FakePage> = {};
  for (const [path, text] of Object.entries(readTree(join(FIXTURE, "live")))) {
    pages[path === "page.html" ? SPACE.replace(/\/$/, "") : `${SPACE}${path}`] = text;
  }
  const fetcher = new FakeSiteFetcher(pages);
  const result = await readGitbookSite(SPACE.replace(/\/$/, ""), fetcher, { maxPages: 1_000 });
  if (!result.ok) throw new Error(result.message);
  return { site: result.site, fetcher };
}

function convertLive(site: SiteFiles, withHrefs: boolean): ConvertedSite {
  const files = finishSiteFiles(site, (index) => `.gitbook/assets/${imageName(site.images[index]!)}`);
  const images = Object.fromEntries(site.images.map((url) => [`.gitbook/assets/${imageName(url)}`, 1_000]));
  const result = convertDocs({ repository: "nukeop/nuclear", path: null, files, images, ...(withHrefs ? { pageHrefs: site.pageHrefs } : {}) });
  if (!result.ok) throw new Error(result.message);
  return result.site;
}

describe("A GitBook site read live gives the pages of its repository", () => {
  it("has the same pages, URLs, titles, navigation and content", async () => {
    const { site, fetcher } = await readLiveSite();
    const repository = fromRepository();
    const live = convertLive(site, true);

    expect(site.skipped).toEqual([]);
    expect(fetcher.requested).toHaveLength(2 + Object.keys(site.pageHrefs).length);
    expect(live.pages.map((page) => [page.href, page.title])).toEqual(repository.pages.map((page) => [page.href, page.title]));
    expect(live.sections).toEqual(repository.sections);
    expect(live.oldUrls).toEqual(repository.oldUrls);
    expect(live.redirects).toEqual(repository.redirects);
    expect(live.images.map((image) => image.sourcePath).sort()).toEqual(repository.images.map((image) => image.sourcePath).sort());
    for (const report of [live.report, repository.report]) {
      expect([report.brokenLinks.count, report.missingImages.count, report.pagesToCheck.count, report.skipped.count]).toEqual([0, 0, 0, 0]);
    }

    const content = (result: ConvertedSite) => new Map(result.pages.map((page) => [page.href, page.content]));
    const liveContent = content(live);
    for (const [href, text] of content(repository)) {
      // The live site shows this page with other headings than the repository: GitBook dropped
      // the empty `## Paths` heading and made `### Appdata` and `### Config` level 2.
      if (href === "/misc/platform-specific") continue;
      expect(liveContent.get(href), href).toBe(text);
    }
    const platform = liveContent.get("/misc/platform-specific")!;
    expect(platform).toContain("\n## Appdata\n");
    expect(platform).not.toContain("## Paths");
  });

  it("keeps the same URLs when the converter takes them from SUMMARY.md alone", async () => {
    const { site } = await readLiveSite();
    expect(convertLive(site, false).pages.map((page) => page.href)).toEqual(fromRepository().pages.map((page) => page.href));
  });

  it("names the site as the live site does", async () => {
    const { site } = await readLiveSite();
    // The repository's .gitbook.yaml says "Nuclear Documentation"; the live site is called "Nuclear".
    expect(convertLive(site, true).branding.name).toBe("Nuclear");
    expect(fromRepository().branding.name).toBe("Nuclear Documentation");
  });
});
