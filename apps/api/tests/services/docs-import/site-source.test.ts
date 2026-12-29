import { describe, expect, it, vi } from "vitest";
import type { SiteFetcher, SiteFiles, SiteReadResult } from "@doxahq/docs-import/site";
import { siteImageToken } from "@doxahq/docs-import/site";
import { fakeSiteFetcher } from "./fake-site-fetcher";

const readers = vi.hoisted(() => ({ result: null as null | SiteReadResult }));
vi.mock("@doxahq/docs-import/site", async (importOriginal) => {
  const original = await importOriginal<typeof import("@doxahq/docs-import/site")>();
  const read = async () => readers.result!;
  return { ...original, readGitbookSite: read, readMintlifySite: read };
});

const { readSiteSource } = await import("../../../src/services/docs-import/site-source");

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, ...new Array(16).fill(0)]);
const SVG = new TextEncoder().encode('<?xml version="1.0"?>\n<!-- logo --><svg xmlns="http://www.w3.org/2000/svg"></svg>');

function site(overrides: Partial<SiteFiles> = {}): SiteFiles {
  return {
    tool: "gitbook",
    files: {
      "SUMMARY.md": "* [Guide](guides/guide.md)",
      "guides/guide.md": `# Guide\n\n![a](${siteImageToken(0)}) ![b](${siteImageToken(1)}) ![c](${siteImageToken(2)})`,
    },
    images: ["https://files.gitbook.io/a.png", "https://files.gitbook.io/logo", "https://files.gitbook.io/gone.png"],
    imageFolder: ".gitbook/assets",
    imageLinks: "relative",
    pageHrefs: { "guides/guide.md": "/guides/guide" },
    skipped: [{ sourcePath: "llms.txt", href: null, detail: "Other space", message: "Not copied." }],
    ...overrides,
  };
}

const read = (fetcher: SiteFetcher, maxPages = 10) => readSiteSource({ startUrl: "https://docs.acme.com", tool: "gitbook", fetcher, limits: { maxPages } });

describe("readSiteSource", () => {
  it("downloads the images by their bytes, links them from the page, and keeps a missing one at its old address", async () => {
    readers.result = { ok: true, site: site() };
    const fetcher = fakeSiteFetcher({}, { "https://files.gitbook.io/a.png": PNG, "https://files.gitbook.io/logo": SVG });
    const files = await read(fetcher);

    const page = files.files["guides/guide.md"]!;
    const [png, svg] = [...files.images.keys()];
    expect(png).toMatch(/^\.gitbook\/assets\/[0-9a-f]{16}\/a\.png$/);
    expect(svg).toMatch(/^\.gitbook\/assets\/[0-9a-f]{16}\/logo\.svg$/);
    expect(page).toContain(`![a](../${png})`);
    expect(page).toContain(`![b](../${svg})`);
    expect(page).toContain("![c](https://files.gitbook.io/gone.png)");
    expect(files).toMatchObject({ otherFiles: [], pageHrefs: { "guides/guide.md": "/guides/guide" } });
    expect(files.skipped).toEqual([
      { sourcePath: "llms.txt", href: null, detail: "Other space", message: "Not copied." },
      { sourcePath: "guides/guide.md", href: "/guides/guide", detail: "https://files.gitbook.io/gone.png", message: "The old site did not send this image, so the page still loads it from there." },
    ]);
    expect(fetcher.bytesCalls).toEqual([site().images]);
  });

  it("keeps the file name of each image, also from an image service, and keeps two images with one name apart", async () => {
    const images = [
      "https://mintlify-assets.b-cdn.net/Big%20Bend.jpg?w=800",
      "https://acme.com/_next/image?url=%2Fimages%2Fhero.png&w=1080",
      "https://cdn.acme.com/one/hero.png",
      "https://cdn.acme.com/",
    ];
    readers.result = { ok: true, site: site({ images, files: { "a.md": images.map((_, index) => `![](${siteImageToken(index)})`).join("\n") } }) };
    const files = await read(fakeSiteFetcher({}, Object.fromEntries(images.map((address) => [address, PNG]))));
    const names = [...files.images.keys()];
    expect(names.map((path) => path.split("/").slice(-1)[0])).toEqual(["big-bend.png", "hero.png", "hero.png", "image.png"]);
    expect(new Set(names).size).toBe(4);
  });

  it("refuses a file that only says that it is an image", async () => {
    readers.result = { ok: true, site: site() };
    const html = new TextEncoder().encode("<html>Not found</html>");
    const files = await read(fakeSiteFetcher({}, { "https://files.gitbook.io/a.png": html }));
    expect(files.images.size).toBe(0);
    expect(files.skipped).toContainEqual({
      sourcePath: "guides/guide.md",
      href: "/guides/guide",
      detail: "https://files.gitbook.io/a.png",
      message: "This file is not a PNG, JPEG, WebP, GIF, ICO or SVG image, so the page still loads it from the old site.",
    });
  });

  it("names the same snapshot for the same site, whatever order it came in", async () => {
    readers.result = { ok: true, site: site({ images: [] }) };
    const first = await read(fakeSiteFetcher({}));
    readers.result = { ok: true, site: site({ images: [], files: Object.fromEntries(Object.entries(site().files).reverse()) }) };
    const second = await read(fakeSiteFetcher({}));
    expect(first.commit).toMatch(/^[0-9a-f]{64}$/);
    expect(second.commit).toBe(first.commit);
    readers.result = { ok: true, site: site({ images: [], files: { ...site().files, "new.md": "New" } }) };
    expect((await read(fakeSiteFetcher({}))).commit).not.toBe(first.commit);
  });

  it("turns a failed read into the error that the import shows", async () => {
    readers.result = { ok: false, code: "docs_site_blocked", message: "docs.acme.com did not let Doxa read it." };
    await expect(read(fakeSiteFetcher({}))).rejects.toMatchObject({ code: "docs_site_blocked", message: "docs.acme.com did not let Doxa read it." });
  });

  it("stops a site with more files than an import takes", async () => {
    const files = Object.fromEntries(Array.from({ length: 5_001 }, (_, index) => [`p${index}.md`, "x"]));
    readers.result = { ok: true, site: site({ files, images: [] }) };
    await expect(read(fakeSiteFetcher({}))).rejects.toMatchObject({ code: "too_many_files" });
  });
});
