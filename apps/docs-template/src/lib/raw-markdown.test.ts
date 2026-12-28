import { resolveSiteConfig } from "@doxahq/site-config";
import { describe, expect, test, vi } from "vitest";

import { tryRawMarkdownResponse } from "./raw-markdown";

const resolvePage = async (pathname: string) => ({
  type: "not_found" as const,
  href: pathname,
  slug: pathname.slice(1),
});

describe("tryRawMarkdownResponse", () => {
  test("reads raw markdown from the request-scoped runtime source", async () => {
    const source = {
      resolvePage,
      getFeatureConfig: async () => resolveSiteConfig({}).features,
      getRawPage: vi.fn(async () => ({
        slug: "guide",
        href: "/guide",
        title: "Guide",
        description: "",
        sourcePath: "guide/index.mdx",
        body: "---\ntitle: Guide\n---\n\n# Guide",
      })),
    };

    const response = await tryRawMarkdownResponse("/guide.md", source);

    expect(source.getRawPage).toHaveBeenCalledWith("guide");
    expect(response?.status).toBe(200);
    expect(await response?.text()).toContain("# Guide");
  });

  test.each([
    ["/API/v1.2/my_page.md", "API/v1.2/my_page"],
    ["/guides/v1.2.md", "guides/v1.2"],
    ["/guides/node.js.md", "guides/node.js"],
  ])("serves %s from the page path %s", async (pathname, slug) => {
    const source = {
      resolvePage,
      getFeatureConfig: async () => resolveSiteConfig({}).features,
      getRawPage: vi.fn(async () => ({
        slug,
        href: `/${slug}`,
        title: "Page",
        description: "",
        sourcePath: `source/${slug}/index.mdx`,
        body: "# Page",
      })),
    };

    const response = await tryRawMarkdownResponse(pathname, source);

    expect(source.getRawPage).toHaveBeenCalledWith(slug);
    expect(await response?.text()).toBe("# Page");
  });

  test("returns 404 when the scoped version has no matching page", async () => {
    const source = {
      resolvePage,
      getRawPage: vi.fn(async () => null),
      getFeatureConfig: async () => resolveSiteConfig({}).features,
    };

    const response = await tryRawMarkdownResponse("/missing.md", source);

    expect(response?.status).toBe(404);
  });

  test("redirects the Markdown URL of a moved page", async () => {
    const source = {
      getRawPage: async () => null,
      getFeatureConfig: async () => resolveSiteConfig({}).features,
      resolvePage: vi.fn(async () => ({
        type: "redirect" as const,
        href: "/café/new",
        status: 308 as const,
      })),
    };

    const response = await tryRawMarkdownResponse("/old/page.md", source);

    expect(source.resolvePage).toHaveBeenCalledWith("/old/page");
    expect(response?.status).toBe(308);
    expect(response?.headers.get("location")).toBe("/caf%C3%A9/new.md");
  });

  test("does not read raw content when the site's feature is disabled", async () => {
    const source = {
      resolvePage,
      getRawPage: vi.fn(async () => null),
      getFeatureConfig: async () =>
        resolveSiteConfig({ features: { rawMarkdown: false } }).features,
    };
    expect(await tryRawMarkdownResponse("/guide.md", source)).toBeNull();
    expect(source.getRawPage).not.toHaveBeenCalled();
  });
});
