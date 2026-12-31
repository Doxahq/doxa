import { beforeEach, describe, expect, test, vi } from "vitest";
import type { DocsImportReport } from "@doxahq/contracts/docs-import";
import { importedImageUrl, type ConvertedPage, type ConvertedSite } from "@doxahq/docs-import/types";
import { SITE_REDIRECT_LIMITS } from "@doxahq/site-config";
import type { Env } from "../../../src/env";

const mocks = vi.hoisted(() => ({ upload: vi.fn() }));
vi.mock("../../../src/services/site-assets/service", () => ({
  SiteAssetsService: { fromEnv: () => ({ uploadForGeneration: mocks.upload }) },
}));

const { toImportedSite } = await import("../../../src/services/docs-import/imported-site");

const TARGET = { projectId: "project-1", siteId: "site-1" };
const env = {} as Env;
const svg = (body: string) =>
  new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${body}</svg>`);

const page = (href: string, content = `# ${href}`): ConvertedPage => ({
  title: href,
  href,
  sourcePath: `docs${href}.md`,
  content,
});

function converted(overrides: Partial<ConvertedSite> = {}): ConvertedSite {
  const none = { count: 0, items: [] };
  const report: DocsImportReport = {
    tool: "mintlify",
    docsPath: "docs",
    pageCount: 0,
    imageCount: 0,
    redirectCount: 0,
    pagesToCheck: none,
    brokenLinks: none,
    missingImages: none,
    skipped: none,
  };
  return {
    tool: "mintlify",
    sections: [{ slug: "default", label: "Docs", nodes: [{ title: "Start", href: "/start" }] }],
    pages: [page("/start")],
    images: [],
    redirects: [],
    branding: { name: "Acme" },
    oldUrls: ["/start"],
    report,
    ...overrides,
  };
}

const convert = (site: ConvertedSite, images = new Map<string, Uint8Array>()) => toImportedSite(env, TARGET, site, images);

beforeEach(() => {
  mocks.upload.mockReset();
  mocks.upload.mockImplementation(async (_project: string, _site: string, kind: string) => ({ ref: `asset:${kind}` }));
});

describe("toImportedSite", () => {
  test("keeps a page out of the version when its address could leave the site folder", async () => {
    const result = await convert(
      converted({
        pages: [page("/start"), page("/../../other/index"), page("/a b"), page("/start", "# Twice")],
        sections: [
          {
            slug: "default",
            label: "Docs",
            nodes: [{ heading: "Guide" }, { title: "Start", href: "/start" }, { title: "Bad", href: "/../../other/index" }],
          },
        ],
      }),
    );

    expect(result.content.pages.map(({ href, content }) => [href, content])).toEqual([["/start", "# /start"]]);
    expect(result.content.navigation.nodesBySection.get("default")).toEqual([
      { heading: "Guide" },
      { title: "Start", href: "/start" },
    ]);
    expect(result.report.pageCount).toBe(1);
    expect(result.report.skipped.count).toBe(3);
    expect(result.report.skipped.items.at(-1)?.message).toBe("Another page already has this address.");
  });

  test("a site without a usable page is no site", async () => {
    await expect(convert(converted({ pages: [page("/../x")] }))).rejects.toMatchObject({ code: "docs_not_found" });
  });

  test("stores each image under its own name, without the scripts of an SVG", async () => {
    const result = await convert(
      converted({
        pages: [page("/start", `![a](${importedImageUrl(0)}) ![b](${importedImageUrl(1)})`)],
        images: [{ sourcePath: "images/Flow Chart.svg" }, { sourcePath: "other/Flow Chart.svg" }],
      }),
      new Map([
        ["images/Flow Chart.svg", svg(`<script>alert(1)</script><rect width="1" height="1" onclick="alert(1)"/>`)],
        ["other/Flow Chart.svg", svg(`<circle r="1"/>`)],
      ]),
    );

    expect(result.content.assets).toHaveLength(2);
    expect(new Set(result.content.assets.map(({ path }) => path)).size).toBe(2);
    const stored = new TextDecoder().decode(result.content.assets[0]?.content as Uint8Array);
    expect(stored).toContain("<rect");
    expect(stored).not.toMatch(/script|onclick/);
    const content = result.content.pages[0]?.content ?? "";
    expect(content).not.toContain("__doxa-import-image");
    for (const { path } of result.content.assets) expect(content).toContain(path.split("/").at(-1));
    expect(result.report.imageCount).toBe(2);
  });

  test("stores a drawing of a page from its text, cleaned as any SVG file", async () => {
    const drawing = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10" stroke-width="2"/><script>alert(1)</script></svg>`;
    const result = await convert(
      converted({
        pages: [page("/start", `<Card title="Ops" iconImage="${importedImageUrl(0)}" />`)],
        images: [{ sourcePath: "doxa-drawings/icon-1.svg", content: drawing }],
      }),
    );

    expect(result.content.assets).toHaveLength(1);
    const stored = new TextDecoder().decode(result.content.assets[0]?.content as Uint8Array);
    expect(stored).toContain('stroke-width="2"');
    expect(stored).not.toContain("script");
    expect(result.content.pages[0]?.content).toContain(result.content.assets[0]!.path.split("/").at(-1));
    expect(result.report.missingImages.count).toBe(0);
  });

  test("reports an image that is absent or is no image, and names its page", async () => {
    const result = await convert(
      converted({
        pages: [page("/start"), page("/guide", `![a](${importedImageUrl(0)}) ![b](${importedImageUrl(1)})`)],
        images: [{ sourcePath: "gone.png" }, { sourcePath: "fake.png" }],
      }),
      new Map([["fake.png", new TextEncoder().encode("<html><script>alert(1)</script></html>")]]),
    );

    expect(result.content.assets).toEqual([]);
    expect(result.report.missingImages.count).toBe(2);
    expect(result.report.missingImages.items.map(({ detail, href }) => [detail, href])).toEqual([
      ["gone.png", "/guide"],
      ["fake.png", "/guide"],
    ]);
  });

  test("puts the brand, the home page and the redirects in the site config", async () => {
    const result = await convert(
      converted({
        homePage: "/start",
        redirects: [{ from: "/old", to: "/start" }],
        branding: { name: "Acme", primaryColor: "#0a7bff", logoLight: "logo.svg", favicon: "icon.svg" },
      }),
      new Map([
        ["logo.svg", svg("")],
        ["icon.svg", svg("")],
      ]),
    );

    expect(result.content.siteConfig).toMatchObject({
      name: "Acme",
      homePage: "/start",
      redirects: [{ from: "/old", to: "/start" }],
      theme: { primary: "#0a7bff" },
    });
    // Mintlify and GitBook show an uploaded logo alone, without the site name.
    expect(result.content.siteConfig.branding.logo.showName).toBe(false);
    expect(mocks.upload.mock.calls.map(([, , kind]) => kind)).toEqual(["logo", "favicon"]);
    expect(result.report.redirectCount).toBe(1);
  });

  test("a logo that Doxa refuses does not stop the import", async () => {
    mocks.upload.mockRejectedValue(new Error("not an image"));
    const result = await convert(
      converted({ branding: { name: "Acme", logoLight: "logo.png" } }),
      new Map([["logo.png", new Uint8Array([1])]]),
    );

    expect(result.content.pages).toHaveLength(1);
    expect(result.report.skipped.items).toEqual([
      expect.objectContaining({ sourcePath: "logo.png", message: expect.stringContaining("Add it in the site settings") }),
    ]);
    // Without the logo, the header shows the site name.
    expect(result.content.siteConfig.branding.logo).not.toHaveProperty("showName");
  });

  test("a home page that no page has is left out, and too many redirects are counted", async () => {
    const redirects = Array.from({ length: SITE_REDIRECT_LIMITS.entries + 5 }, (_, index) => ({ from: `/o${index}`, to: "/start" }));
    const result = await convert(converted({ homePage: "/gone", redirects }));

    expect(result.content.siteConfig.homePage).toBeFalsy();
    expect(result.content.siteConfig.redirects).toHaveLength(SITE_REDIRECT_LIMITS.entries);
    expect(result.report.redirectCount).toBe(SITE_REDIRECT_LIMITS.entries);
    expect(result.report.skipped.items[0]?.message).toContain("left out 5 of");
  });
});
