import { describe, expect, it } from "vitest";

import { convertDocs, type ConvertedSite } from "../src";
import { finishSiteFiles } from "../src/site";
import { readMintlifySite } from "../src/site/mintlify/read-site";
import { coderoneRepository, coderoneSite, fakeFetcher } from "./mintlify-site-support";

/**
 * The reader rebuilds the repository of a live Mintlify site. Converting its
 * files must give the pages that converting the real repository gives. The
 * fixture is five pages of coderone.mintlify.site/docs and the same files of
 * github.com/ipenywis/docs.
 */
async function liveSite(): Promise<ConvertedSite> {
  const read = await readMintlifySite("https://coderone.mintlify.site/docs/quickstart", fakeFetcher(coderoneSite()), { maxPages: 100 });
  if (!read.ok) throw new Error(read.message);
  const { site } = read;
  // The logo and the favicon download, the pictures of the pages do not: they keep their old addresses, as in the repository.
  const stored = (index: number) => (/\/(?:logo\/(?:light|dark)|favicon)\.svg\?/.test(site.images[index]!) ? `${site.imageFolder}/${index}.svg` : null);
  const files = finishSiteFiles(site, stored);
  const images = Object.fromEntries(site.images.flatMap((_, index) => (stored(index) ? [[stored(index)!, 500]] : [])));
  const result = convertDocs({ repository: "ipenywis/docs", path: null, files, images, pageHrefs: site.pageHrefs });
  if (!result.ok) throw new Error(result.message);
  return result.site;
}

function repositorySite(): ConvertedSite {
  const images = { "logo/light.svg": 500, "logo/dark.svg": 500, "favicon.svg": 500 };
  const result = convertDocs({ repository: "ipenywis/docs", path: null, files: coderoneRepository(), images });
  if (!result.ok) throw new Error(result.message);
  return result.site;
}

/**
 * The differences that come from the Mintlify build, not from the reader:
 * typographic quotes, `md` fences named `markdown`, and bold in italic for
 * italic in bold. Both draw the same text.
 */
function withoutBuildDifferences(content: string): string {
  return content
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/^(\s*`{3,})markdown$/gm, "$1md")
    .replace(/(?<=\s)_\*\*([\w ]+)\*\*_(?=\s)/g, "**_$1_**");
}

describe("Mintlify site equivalence", () => {
  it("gives the pages, menu, links and branding of the repository", async () => {
    const live = await liveSite();
    const repository = repositorySite();

    expect(live.pages.map(({ href, title, sourcePath }) => ({ href, title, sourcePath }))).toEqual(
      repository.pages.map(({ href, title, sourcePath }) => ({ href, title, sourcePath })),
    );
    for (const [index, page] of live.pages.entries()) {
      expect(withoutBuildDifferences(page.content), page.href).toBe(withoutBuildDifferences(repository.pages[index]!.content));
    }
    expect(live.sections).toEqual(repository.sections);
    expect(live.homePage).toBe(repository.homePage);
    expect(live.links).toEqual(repository.links);
    expect(live.redirects).toEqual(repository.redirects);
    expect(live.oldUrls).toEqual(repository.oldUrls);
    expect(live.report.brokenLinks).toEqual(repository.report.brokenLinks);
  });

  it("differs only in the names of the image files", async () => {
    const { branding } = await liveSite();
    const repository = repositorySite().branding;
    expect({ ...branding, logoLight: undefined, logoDark: undefined, favicon: undefined }).toEqual({ ...repository, logoLight: undefined, logoDark: undefined, favicon: undefined });
    expect([branding.logoLight, branding.logoDark, branding.favicon]).toEqual(["images/doxa-site/1.svg", "images/doxa-site/2.svg", "images/doxa-site/3.svg"]);
    expect([repository.logoLight, repository.logoDark, repository.favicon]).toEqual(["logo/light.svg", "logo/dark.svg", "favicon.svg"]);
  });

  it("keeps the typographic quotes of the live site", async () => {
    const quickstart = (await liveSite()).pages.find((page) => page.href === "/quickstart")!;
    expect(quickstart.content).toContain("you didn’t already have one");
  });
});
