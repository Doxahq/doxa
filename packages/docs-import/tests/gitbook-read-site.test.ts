import { describe, expect, it } from "vitest";

import { convertDocs } from "../src";
import { finishSiteFiles, readGitbookSite, SITE_READER_BATCH, siteImageToken, type SiteFiles } from "../src/site";
import { FakeSiteFetcher, type FakePage } from "./gitbook-fake-fetcher";
import { convert, sectionNodes } from "./support";

const ORIGIN = "https://docs.example.com";
const SPACE = `${ORIGIN}/guide/`;

/** The space data of a GitBook page, written the way GitBook escapes it inside a script. */
function gitbookHtml(spaceBasePath: string, siteBasePath = spaceBasePath, spaces: { url: string; label: string }[] = []): string {
  const map = spaces.map((space, at) => `"s${at}":{"siteSpaceId":"sitesp_${at}","spaceURL":"${space.url}","breadcrumbs":[{"icon":"book","label":"Group"},{"icon":"book","label":"${space.label}"}]}`).join(",");
  const data = `{"linker":{"urlMode":"url-host","siteHost":"docs.example.com","siteBasePath":"${siteBasePath}","spaceBasePath":"${spaceBasePath}","gitbookURL":"https://open.gitbook.com"},"spaces":{${map}}}`;
  return `<!DOCTYPE html><html><head><meta name="generator" content="GitBook (1)"/></head><body><script>self.__next_f.push([1,"${data.replace(/"/g, '\\"')}"])</script></body></html>`;
}

const note = (path: string) =>
  `> For the complete documentation index, see [llms.txt](${SPACE}llms.txt). Markdown versions of documentation pages are available by appending \`.md\` to page URLs; this page is available as [Markdown](${SPACE}${path}).\n\n`;

function mdPage(path: string, title: string, description: string | null, body: string): string {
  return `${note(path)}# ${title}\n\n${description ? `${description}\n\n` : ""}${body}\n`;
}

const LLMS = `# Acme

## Pages

- [Welcome](${SPACE}readme.md): The Acme guide
- [Get started](${SPACE}getting-started/llms.txt)
  - [Install](${SPACE}getting-started/install.md): Install Acme
  - [Guides](${SPACE}getting-started/guides.md)
    - [First guide](${SPACE}getting-started/guides/first.md): The first one
- [API](${SPACE}api/llms.txt)
`;

const API_LLMS = `# API

> This index lists part of the site. The index for the whole site is at ${SPACE}llms.txt.

## Pages

- [Keys](${SPACE}api/keys.md): API keys
`;

function acmeSite(overrides: Record<string, FakePage> = {}): Record<string, FakePage> {
  return {
    [`${SPACE}getting-started/install`]: gitbookHtml("/guide/"),
    [`${SPACE}llms.txt`]: LLMS,
    [`${SPACE}api/llms.txt`]: API_LLMS,
    [`${SPACE}readme.md`]: mdPage("readme.md", "Welcome", "The Acme guide", "Start with [Install](https://docs.example.com/guide/getting-started/install.md)."),
    [`${SPACE}getting-started/install.md`]: mdPage(
      "getting-started/install.md",
      "Install",
      "Install Acme",
      `<figure><img src="https://123-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2Fs%2Fuploads%2Fshot.png?alt=media" alt="Shot"><figcaption></figcaption></figure>\n\nThen read [the first guide](https://docs.example.com/guide/getting-started/guides/first.md#steps) and the [keys](/guide/api/keys).`,
    ),
    [`${SPACE}getting-started/guides.md`]: mdPage("getting-started/guides.md", "Guides", null, "All guides."),
    [`${SPACE}getting-started/guides/first.md`]: mdPage("getting-started/guides/first.md", "First guide", "The first one", "## Steps\n\nBack to [Install](https://docs.example.com/guide/getting-started/install.md)."),
    [`${SPACE}api/keys.md`]: mdPage("api/keys.md", "Keys", "API keys", "![Diagram](https://123-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2Fs%2Fuploads%2Fshot.png?alt=media)"),
    ...overrides,
  };
}

async function readAcme(overrides: Record<string, FakePage> = {}, maxPages = 100, start = `${SPACE}getting-started/install`) {
  const fetcher = new FakeSiteFetcher(acmeSite(overrides));
  return { fetcher, result: await readGitbookSite(start, fetcher, { maxPages }) };
}

async function readOk(overrides: Record<string, FakePage> = {}): Promise<{ site: SiteFiles; fetcher: FakeSiteFetcher }> {
  const { fetcher, result } = await readAcme(overrides);
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return { site: result.site, fetcher };
}

describe("Reading a GitBook site", () => {
  it("writes the files of the repository: SUMMARY.md, the pages, the image tokens and the old URLs", async () => {
    const { site, fetcher } = await readOk();
    expect(Object.keys(site.files).sort()).toEqual([".gitbook.yaml", "README.md", "SUMMARY.md", "api/keys.md", "getting-started/guides.md", "getting-started/guides/first.md", "getting-started/install.md"]);
    expect(site.files["SUMMARY.md"]).toBe(`# Table of contents

* [Welcome](README.md)

## <a href="#getting-started" id="getting-started"></a>Get started

* [Install](getting-started/install.md)
* [Guides](getting-started/guides.md)
  * [First guide](getting-started/guides/first.md)

## API

* [Keys](api/keys.md)
`);
    expect(site.files[".gitbook.yaml"]).toBe("title: Acme\n");
    expect(site.files["getting-started/install.md"]).toBe(
      `---\ndescription: Install Acme\n---\n\n# Install\n\n<figure><img src="${siteImageToken(0)}" alt="Shot"><figcaption></figcaption></figure>\n\nThen read [the first guide](guides/first.md#steps) and the [keys](../api/keys.md).\n`,
    );
    expect(site.files["getting-started/guides.md"]).toBe("# Guides\n\nAll guides.\n");
    expect(site.files["api/keys.md"]).toContain(`![Diagram](${siteImageToken(0)})`);
    expect(site.images).toEqual(["https://123-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2Fs%2Fuploads%2Fshot.png?alt=media"]);
    expect(site).toMatchObject({ tool: "gitbook", imageFolder: ".gitbook/assets", imageLinks: "relative", skipped: [] });
    expect(site.pageHrefs).toEqual({
      "README.md": "/",
      "getting-started/install.md": "/getting-started/install",
      "getting-started/guides.md": "/getting-started/guides",
      "getting-started/guides/first.md": "/getting-started/guides/first",
      "api/keys.md": "/api/keys",
    });
    // The group without its pages in the index had them in its own llms.txt.
    expect(fetcher.requested).toContain(`${SPACE}api/llms.txt`);
    expect(fetcher.requested).not.toContain(`${SPACE}getting-started/llms.txt`);
  });

  it("gives files that the converter turns into pages at the old URLs", async () => {
    const { site } = await readOk();
    const files = finishSiteFiles(site, (index) => `.gitbook/assets/image-${index}.png`);
    expect(files["getting-started/install.md"]).toContain('<img src="../.gitbook/assets/image-0.png"');
    const result = convertDocs({ repository: "docs.example.com", path: null, files, images: { ".gitbook/assets/image-0.png": 100 }, pageHrefs: site.pageHrefs });
    if (!result.ok) throw new Error(result.message);
    expect(result.site.pages.map((page) => [page.href, page.title])).toEqual([
      ["/", "Welcome"],
      ["/getting-started/install", "Install"],
      ["/getting-started/guides", "Guides"],
      ["/getting-started/guides/first", "First guide"],
      ["/api/keys", "Keys"],
    ]);
    expect(result.site.branding.name).toBe("Acme");
    expect(result.site.pages.find((page) => page.href === "/getting-started/install")!.content).toContain("description: Install Acme");
    expect(result.site.pages.find((page) => page.href === "/getting-started/install")!.content).toContain("[the first guide](/getting-started/guides/first#steps)");
    expect(result.site.report.brokenLinks.count).toBe(0);
    expect(result.site.report.missingImages.count).toBe(0);
  });

  it("reads the pages in batches of the reader", async () => {
    const many = Array.from({ length: 40 }, (_unused, at) => `- [Page ${at}](${SPACE}page-${at}.md)`).join("\n");
    const pages = Object.fromEntries(Array.from({ length: 40 }, (_unused, at) => [`${SPACE}page-${at}.md`, `# Page ${at}\n\nText ${at}.\n`]));
    const { fetcher, result } = await readAcme({ [`${SPACE}llms.txt`]: `# Many\n\n- [Home](${SPACE}readme.md)\n${many}\n`, ...pages });
    expect(result.ok).toBe(true);
    const pageBatches = fetcher.batches.filter((batch) => batch.every((url) => url.endsWith(".md")));
    expect(pageBatches.map((batch) => batch.length)).toEqual([SITE_READER_BATCH, SITE_READER_BATCH, 41 - 2 * SITE_READER_BATCH]);
    expect(fetcher.batches.every((batch) => batch.length <= SITE_READER_BATCH)).toBe(true);
  });

  it("fails the whole read when the site refuses a page", async () => {
    const { result } = await readAcme({ [`${SPACE}api/keys.md`]: { fail: "blocked" } });
    expect(result).toEqual({
      ok: false,
      code: "docs_site_blocked",
      message: "docs.example.com did not let Doxa read its pages. Allow the DoxaImporter user agent on the site, or paste the GitHub link of the docs instead.",
    });
  });

  it("reports a page that does not exist, and keeps its place without a link", async () => {
    const { site } = await readOk({ [`${SPACE}getting-started/guides.md`]: { fail: "not_found" } });
    expect(site.skipped).toEqual([
      {
        sourcePath: "getting-started/guides.md",
        href: "/getting-started/guides",
        detail: `${SPACE}getting-started/guides.md`,
        message: "The site answered that this page does not exist, so it is not in the import.",
      },
    ]);
    expect(site.files["SUMMARY.md"]).toContain("* Guides\n  * [First guide](getting-started/guides/first.md)");
    expect(site.pageHrefs["getting-started/guides.md"]).toBeUndefined();
  });

  it("stops before it reads the pages of a site above the limit", async () => {
    const { fetcher, result } = await readAcme({}, 4);
    expect(result).toMatchObject({ ok: false, code: "site_too_large" });
    expect(fetcher.requested.filter((url) => url.endsWith(".md"))).toEqual([]);
  });

  it("fails clearly for a site without llms.txt", async () => {
    const { result } = await readAcme({ [`${SPACE}llms.txt`]: { fail: "not_found" } });
    expect(result).toMatchObject({ ok: false, code: "docs_site_unreadable" });
    expect(!result.ok && result.message).toContain("has no llms.txt");
    const invalid = await readGitbookSite("ftp://docs.example.com/guide", new FakeSiteFetcher({}), { maxPages: 10 });
    expect(invalid).toMatchObject({ ok: false, code: "docs_site_unreadable" });
  });

  it("finds the space from the llms.txt files of the folders when the page has no space data", async () => {
    const { fetcher, result } = await readAcme({
      [`${SPACE}getting-started/install`]: "<html><body>No data</body></html>",
      [`${ORIGIN}/llms.txt`]: { redirect: `${SPACE}llms.txt` },
      [`${SPACE}getting-started/llms.txt`]: `# Get started\n\n> This index lists part of the site. The index for the whole site is at ${SPACE}llms.txt.\n\n- [Install](${SPACE}getting-started/install.md)\n`,
    });
    if (!result.ok) throw new Error(result.message);
    expect(fetcher.batches[1]).toEqual([`${SPACE}getting-started/install/llms.txt`, `${SPACE}getting-started/llms.txt`, `${SPACE}llms.txt`, `${ORIGIN}/llms.txt`]);
    expect(result.site.pageHrefs["README.md"]).toBe("/");
    expect(Object.keys(result.site.pageHrefs)).toHaveLength(5);
  });
});

describe("A GitBook site with site sections and variants", () => {
  const SECTIONS = [
    { title: "Documentation", url: "/guide" },
    { title: "Developers", url: "/guide/developers" },
    { group: "Resources", children: [{ title: "Changelog", url: "/guide/changelog" }] },
  ] as const;
  const spaces = [
    { url: SPACE, label: "Documentation" },
    { url: `${ORIGIN}/guide/fr/`, label: "Français" },
    { url: `${SPACE}developers/`, label: "Developers" },
    { url: `${SPACE}developers/v1/`, label: "v1" },
    { url: `${SPACE}changelog/`, label: "Changelog" },
  ];

  /** The page data of a site with sections: the section tabs get the list of sections. */
  function sectionsHtml(spaceBasePath: string): string {
    const section = (title: string, url: string, at: number) => `{"id":"sitesc_${at}","title":"${title}","description":"$undefined","icon":"book","object":"site-section","url":"${url}"}`;
    const list = SECTIONS.map((entry, at) =>
      "group" in entry
        ? `{"id":"sitescg_${at}","title":"${entry.group}","icon":"info","object":"site-section-group","children":[${entry.children.map((child, index) => section(child.title, child.url, 10 + index)).join(",")}]}`
        : section(entry.title, entry.url, at),
    ).join(",");
    const own = spaces.filter((space) => space.url !== `${ORIGIN}${spaceBasePath}`);
    const tabs = `<script>self.__next_f.push([1,"${`{"sections":{"list":[${list}],"current":${section("Documentation", "/guide", 0)}}}`.replace(/"/g, '\\"')}"])</script>`;
    return gitbookHtml(spaceBasePath, "/guide/", own).replace("</body>", `${tabs}</body>`);
  }

  const siteIndex = `# Acme

## Documentation

- [Welcome](${SPACE}readme.md): The Acme guide
- [Install](${SPACE}install.md)
- [Bienvenue](${ORIGIN}/guide/fr/readme.md)

## Developers

- [Developers](${SPACE}developers/llms.txt): Build on Acme

## Resources

### Changelog

- [2024](${SPACE}changelog/2024.md): What changed
`;
  const developersIndex = `# Developers

> This index lists part of the site. The index for the whole site is at ${SPACE}llms.txt.

## Pages

- [Developer docs](${SPACE}developers/readme.md): Build on Acme
- [SDK](${SPACE}developers/sdk.md)
- [Old SDK](${SPACE}developers/v1/sdk.md)
`;
  const pages: Record<string, FakePage> = {
    [`${SPACE}install`]: sectionsHtml("/guide/"),
    [`${SPACE}developers/sdk`]: sectionsHtml("/guide/developers/"),
    [`${ORIGIN}/guide/fr/install`]: sectionsHtml("/guide/fr/"),
    [`${SPACE}llms.txt`]: siteIndex,
    [`${SPACE}developers/llms.txt`]: developersIndex,
    [`${SPACE}readme.md`]: "# Welcome\n\nThe Acme guide\n\nSee the [SDK](https://docs.example.com/guide/developers/sdk.md) and the [changes](https://docs.example.com/guide/changelog/2024.md#march).\n",
    [`${SPACE}install.md`]: "# Install\n\nText.\n",
    [`${SPACE}developers/readme.md`]: "# Developer docs\n\nBuild on Acme\n\nRead the [install page](https://docs.example.com/guide/install.md) and the [old SDK](https://docs.example.com/guide/developers/v1/sdk.md).\n",
    [`${SPACE}developers/sdk.md`]: "# SDK\n\nBack to [the start](https://docs.example.com/guide/developers).\n",
    [`${SPACE}changelog/2024.md`]: "# 2024\n\nWhat changed\n\n## March\n\nText.\n",
  };

  async function read(start: string, maxPages = 100) {
    const fetcher = new FakeSiteFetcher(pages);
    return { fetcher, result: await readGitbookSite(start, fetcher, { maxPages }) };
  }

  it("reads the default version of every section, each in its own folder, at its live URL", async () => {
    const { fetcher, result } = await read(`${SPACE}install`);
    if (!result.ok) throw new Error(result.message);
    const { site } = result;
    expect(site.pageHrefs).toEqual({
      "README.md": "/",
      "install.md": "/install",
      "developers/README.md": "/developers",
      "developers/sdk.md": "/developers/sdk",
      "changelog/2024.md": "/changelog/2024",
    });
    expect(site.files["developers/SUMMARY.md"]).toBe("# Table of contents\n\n* [Developer docs](README.md)\n* [SDK](sdk.md)\n");
    expect(site.files["changelog/SUMMARY.md"]).toBe("# Table of contents\n\n* [2024](2024.md)\n");
    expect(JSON.parse(site.files[".gitbook/doxa-sections.json"]!)).toEqual({
      sections: [
        { folder: "", title: "Documentation" },
        { folder: "developers", title: "Developers" },
        { folder: "changelog", title: "Changelog" },
      ],
    });
    // Links between sections become relative paths; a link to a variant keeps its old address.
    expect(site.files["README.md"]).toContain("[SDK](developers/sdk.md) and the [changes](changelog/2024.md#march)");
    expect(site.files["developers/README.md"]).toContain("[install page](../install.md) and the [old SDK](https://docs.example.com/guide/developers/v1/sdk.md)");
    expect(site.files["developers/sdk.md"]).toContain("[the start](README.md)");
    expect(site.skipped.map((item) => item.detail)).toEqual([`Français: ${ORIGIN}/guide/fr/`, `v1: ${SPACE}developers/v1/`]);
    // The page, the site index, the index of the section that the site index only names, and the pages.
    expect(fetcher.requested).toHaveLength(3 + 5);
  });

  it("gives one Doxa section per GitBook section, with the labels and the order of the live site", async () => {
    const { result } = await read(`${SPACE}install`);
    if (!result.ok) throw new Error(result.message);
    const converted = convertDocs({ repository: "docs.example.com", path: null, files: finishSiteFiles(result.site, () => null), images: {}, pageHrefs: result.site.pageHrefs });
    if (!converted.ok) throw new Error(converted.message);
    expect(converted.site.pages.map((page) => page.href)).toEqual(["/", "/install", "/developers", "/developers/sdk", "/changelog/2024"]);
    expect(converted.site.sections).toEqual([
      { slug: "default", label: "Documentation", nodes: [{ title: "Welcome", href: "/" }, { title: "Install", href: "/install" }] },
      { slug: "developers", label: "Developers", nodes: [{ title: "Developer docs", href: "/developers" }, { title: "SDK", href: "/developers/sdk" }] },
      { slug: "changelog", label: "Changelog", nodes: [{ title: "2024", href: "/changelog/2024" }] },
    ]);
    expect(converted.site.branding.name).toBe("Acme");
    expect(converted.site.pages[0]!.content).toContain("[SDK](/developers/sdk)");
    expect(converted.site.report.skipped.count).toBe(0);
    expect(converted.site.report.brokenLinks.count).toBe(0);
  });

  it("reads the whole site also from a page of another section", async () => {
    const { result } = await read(`${SPACE}developers/sdk`);
    if (!result.ok) throw new Error(result.message);
    expect(Object.keys(result.site.pageHrefs)).toHaveLength(5);
    expect(result.site.skipped.map((item) => item.detail)).toEqual([`Français: ${ORIGIN}/guide/fr/`, `v1: ${SPACE}developers/v1/`]);
  });

  it("reads the default version when the pasted page is in another language, and says so", async () => {
    const { result } = await read(`${ORIGIN}/guide/fr/install`);
    if (!result.ok) throw new Error(result.message);
    expect(Object.keys(result.site.pageHrefs)).toHaveLength(5);
    expect(result.site.skipped[0]).toEqual({
      sourcePath: "llms.txt",
      href: null,
      detail: `${ORIGIN}/guide/fr/`,
      message: "The pasted address is in a version or language that is not the default one. Doxa imported the default one of each section.",
    });
  });

  it("counts the pages of all sections together against the limit", async () => {
    expect((await read(`${SPACE}install`, 5)).result.ok).toBe(true);
    const { fetcher, result } = await read(`${SPACE}install`, 4);
    expect(result).toMatchObject({ ok: false, code: "site_too_large" });
    expect(fetcher.requested.filter((url) => url.endsWith(".md"))).toEqual([]);
  });

  it("reads a site without sections and lists its other versions", async () => {
    const fetcher = new FakeSiteFetcher({
      [`${SPACE}install`]: gitbookHtml("/guide/", "/guide/", [{ url: `${SPACE}v2/`, label: "v2" }]),
      [`${SPACE}llms.txt`]: `# Acme\n\n- [Welcome](${SPACE}readme.md)\n- [Install](${SPACE}install.md)\n`,
      [`${SPACE}readme.md`]: "# Welcome\n",
      [`${SPACE}install.md`]: "# Install\n",
    });
    const result = await readGitbookSite(`${SPACE}install`, fetcher, { maxPages: 10 });
    if (!result.ok) throw new Error(result.message);
    expect(result.site.files[".gitbook/doxa-sections.json"]).toBeUndefined();
    expect(result.site.skipped).toEqual([
      { sourcePath: "llms.txt", href: null, detail: `v2: ${SPACE}v2/`, message: "This is another version or language of the docs. Doxa imports the default one of each section." },
    ]);
  });
});

describe("GitBook site sections in the converter", () => {
  const files = {
    ".gitbook/doxa-sections.json": JSON.stringify({ sections: [{ folder: "", title: "Docs" }, { folder: "api", title: "API" }, { folder: "more", title: "More" }] }),
    "SUMMARY.md": "# Table of contents\n\n* [Home](README.md)\n",
    "README.md": "# Home\n",
    "api/SUMMARY.md": "# Table of contents\n\n* [Keys](keys.md)\n",
    "api/keys.md": "# Keys\n",
    "more/SUMMARY.md": "# Table of contents\n\n* [Notes](notes.md)\n* [Other](other.md)\n",
    "more/notes.md": "# Notes\n",
    "more/other.md": "# Other\n",
  };

  it("makes a section of a site section whose pages share no own first segment, with a slug of its title", () => {
    const result = convertDocs({ repository: "docs.example.com", path: null, files, images: {}, pageHrefs: { "README.md": "/", "api/keys.md": "/api/keys", "more/notes.md": "/notes", "more/other.md": "/other" } });
    if (!result.ok) throw new Error(result.message);
    expect(result.site.sections).toEqual([
      { slug: "default", label: "Docs", nodes: [{ title: "Home", href: "/" }] },
      { slug: "api", label: "API", nodes: [{ title: "Keys", href: "/api/keys" }] },
      { slug: "more", label: "More", nodes: [{ title: "Notes", href: "/notes" }, { title: "Other", href: "/other" }] },
    ]);
  });

  it("ignores the list of sections in a repository, which has no live URLs", () => {
    const result = convertDocs({ repository: "acme/docs", path: null, files, images: {} });
    if (!result.ok) throw new Error(result.message);
    expect(result.site.pages.map((page) => page.href)).toEqual(["/"]);
    expect(result.site.report.skipped.items.map((item) => item.message)).toContain("These docs have their own menu. Import this folder on its own to get them.");
  });
});

describe("GitBook pages with the URLs of the live site", () => {
  it("gives a page in pageHrefs exactly that URL", () => {
    const files = { "SUMMARY.md": "# Table of contents\n\n* [Home](README.md)\n\n## Group\n\n* [A](a.md)\n  * [B](b.md)\n", "README.md": "# Home\n", "a.md": "# A\n", "b.md": "# B\n" };
    const repository = convert(files);
    expect(repository.pages.map((page) => page.href)).toEqual(["/", "/group/a", "/group/a/b"]);
    const result = convertDocs({ repository: "docs.example.com", path: null, files, images: {}, pageHrefs: { "a.md": "/old/a-page", "b.md": "/other/b" } });
    if (!result.ok) throw new Error(result.message);
    expect(result.site.pages.map((page) => page.href)).toEqual(["/", "/old/a-page", "/other/b"]);
    expect(result.site.oldUrls).toEqual(["/", "/old/a-page", "/other/b"]);
    expect(sectionNodes(result.site)).toEqual([
      { title: "Home", href: "/" },
      { heading: "Group" },
      { title: "A", href: "/old/a-page" },
      { title: "B", href: "/other/b", depth: 1 },
    ]);
  });
});
