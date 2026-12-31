import { describe, expect, it } from "vitest";
import {
  DEFAULT_LAYOUT,
  docsLayout,
  GROUP_HEADING_STYLES,
  isDefaultLayout,
  PAGE_LINK_STYLES,
  parseSiteConfigLenient,
  parseSiteConfigStrict,
  resolveLayout,
  resolveSiteConfig,
  sidebarPosition,
  sidebarStyle,
  siteConfigJsonSchema,
  toClientSiteConfig,
} from "../src";

const DEFAULTS = {
  sidebar: "beside-content",
  collapsibleGroups: false,
  groupHeadings: "bold",
  pageLinks: "subtle",
  groupLines: true,
} as const;

describe("layout", () => {
  it("is absent unless a config sets it, and the sidebar then sits beside the content", () => {
    const config = resolveSiteConfig({});
    expect("layout" in config).toBe(false);
    expect(sidebarPosition(config)).toBe("beside-content");
  });

  it("keeps a chosen sidebar position, and fills the default inside an empty layout", () => {
    const edge = resolveSiteConfig({ layout: { sidebar: "page-edge" } });
    expect(edge.layout).toEqual({ ...DEFAULTS, sidebar: "page-edge" });
    expect(sidebarPosition(edge)).toBe("page-edge");
    expect(toClientSiteConfig(edge).layout).toEqual({ ...DEFAULTS, sidebar: "page-edge" });
    expect(resolveSiteConfig({ layout: {} }).layout).toEqual(DEFAULTS);
  });

  it("has defaults that equal the schema defaults", () => {
    expect(DEFAULT_LAYOUT).toEqual(DEFAULTS);
  });

  it("rejects an unknown position or key with a pointer to it", () => {
    const result = parseSiteConfigStrict({ layout: { sidebar: "floating", width: 3 } });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues.map(({ path }) => path)).toEqual(
      expect.arrayContaining(["/layout/sidebar", "/layout/width"]),
    );
  });

  it("drops an invalid layout in lenient parsing and keeps the rest", () => {
    const result = parseSiteConfigLenient({ name: "Docs", layout: { sidebar: "floating" } });
    expect(result.config.name).toBe("Docs");
    expect(sidebarPosition(result.config)).toBe("beside-content");
  });

  it("is in the JSON schema for editors, with every sidebar style", () => {
    expect(siteConfigJsonSchema()).toMatchObject({
      properties: {
        layout: {
          properties: {
            groupHeadings: { enum: [...GROUP_HEADING_STYLES], default: "bold" },
            pageLinks: { enum: [...PAGE_LINK_STYLES], default: "subtle" },
            groupLines: { type: "boolean", default: true },
          },
        },
      },
    });
  });

  it("puts the section tabs in the top bar for the page edge layout", () => {
    expect(docsLayout(resolveSiteConfig({}))).toEqual({ ...DEFAULTS, sectionTabs: "below-navbar" });
    expect(docsLayout(resolveSiteConfig({ layout: { sidebar: "page-edge" } }))).toEqual({
      ...DEFAULTS,
      sidebar: "page-edge",
      sectionTabs: "in-navbar",
    });
  });

  it("makes sidebar groups collapsible on request, and only then", () => {
    expect(docsLayout(resolveSiteConfig({})).collapsibleGroups).toBe(false);
    const config = resolveSiteConfig({ layout: { collapsibleGroups: true } });
    expect(config.layout).toEqual({ ...DEFAULTS, collapsibleGroups: true });
    expect(docsLayout(config).collapsibleGroups).toBe(true);
    expect(parseSiteConfigStrict({ layout: { collapsibleGroups: "yes" } }).ok).toBe(false);
  });
});

describe("sidebar style", () => {
  it("is bold headings, subtle page links and lines between groups, for a config without a layout", () => {
    expect(sidebarStyle(resolveSiteConfig({}))).toEqual({
      groupHeadings: "bold",
      pageLinks: "subtle",
      groupLines: true,
    });
  });

  it.each(GROUP_HEADING_STYLES)("keeps the %s group headings", (groupHeadings) => {
    const config = resolveSiteConfig({ layout: { groupHeadings } });
    expect(sidebarStyle(config).groupHeadings).toBe(groupHeadings);
  });

  it.each(PAGE_LINK_STYLES)("keeps the %s page links", (pageLinks) => {
    const config = resolveSiteConfig({ layout: { pageLinks } });
    expect(sidebarStyle(config).pageLinks).toBe(pageLinks);
  });

  it("turns the lines between groups off", () => {
    expect(sidebarStyle(resolveSiteConfig({ layout: { groupLines: false } })).groupLines).toBe(false);
  });

  it("rejects an unknown style with a pointer to each value", () => {
    const result = parseSiteConfigStrict({
      layout: { groupHeadings: "huge", pageLinks: "loud", groupLines: "on" },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues.map(({ path }) => path)).toEqual(
      expect.arrayContaining(["/layout/groupHeadings", "/layout/pageLinks", "/layout/groupLines"]),
    );
  });

  it("keeps the old sidebar look for a site that chooses it", () => {
    const config = resolveSiteConfig({
      layout: { groupHeadings: "small", pageLinks: "bright", groupLines: false },
    });
    expect(sidebarStyle(config)).toEqual({ groupHeadings: "small", pageLinks: "bright", groupLines: false });
  });
});

describe("resolveLayout", () => {
  it("fills every value that a partial layout leaves out", () => {
    expect(resolveLayout({})).toEqual(DEFAULTS);
    expect(resolveLayout({ layout: { pageLinks: "compact" } })).toEqual({ ...DEFAULTS, pageLinks: "compact" });
  });

  it("keeps false and other values that are not the default", () => {
    expect(resolveLayout({ layout: { groupLines: false, collapsibleGroups: true } })).toEqual({
      ...DEFAULTS,
      groupLines: false,
      collapsibleGroups: true,
    });
  });
});

describe("isDefaultLayout", () => {
  it("is true only when every value is the default", () => {
    expect(isDefaultLayout(DEFAULT_LAYOUT)).toBe(true);
    expect(isDefaultLayout({ ...DEFAULT_LAYOUT, groupLines: false })).toBe(false);
    expect(isDefaultLayout({ ...DEFAULT_LAYOUT, groupHeadings: "caps" })).toBe(false);
    expect(isDefaultLayout({ ...DEFAULT_LAYOUT, sidebar: "page-edge" })).toBe(false);
  });
});
