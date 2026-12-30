import { describe, expect, it } from "vitest";

import { convert, mintlifyConfig, pageAt, sectionNodes, type Files } from "./support";

function pages(...paths: string[]): Files {
  return Object.fromEntries(paths.map((path) => [`${path}.mdx`, `---\ntitle: ${path.split("/").at(-1)}\n---\n\nText`]));
}

function site(navigation: unknown, files: Files, rest: Record<string, unknown> = {}) {
  return convert({ "docs.json": mintlifyConfig(navigation, rest), ...files });
}

describe("Mintlify navigation", () => {
  it("nests groups, and lets the page of a nested group hold its pages", () => {
    const result = site(
      { groups: [{ group: "Start", pages: ["intro", { group: "API", pages: ["api/a"] }, { group: "SDK", root: "sdk/overview", pages: ["sdk/js"] }] }] },
      pages("intro", "api/a", "sdk/overview", "sdk/js"),
    );
    expect(sectionNodes(result)).toEqual([
      { heading: "Start" },
      { title: "intro", href: "/intro" },
      { heading: "API", depth: 1 },
      { title: "a", href: "/api/a", depth: 1 },
      { title: "overview", href: "/sdk/overview" },
      { title: "js", href: "/sdk/js", depth: 1 },
    ]);
    expect(result.homePage).toBe("/intro");
  });

  it("keeps the icon of a group as a Doxa icon, and reports one that Doxa does not have", () => {
    const result = site(
      {
        groups: [
          { group: "Start", icon: "lightbulb", pages: ["intro", { group: "API", icon: { name: "plug", style: "solid" }, pages: ["api/a"] }] },
          { group: "More", icon: "fa-solid fa-flag", pages: ["more/b"] },
          { group: "Odd", icon: "no-such-icon", pages: ["odd/c"] },
        ],
      },
      pages("intro", "api/a", "more/b", "odd/c"),
    );
    expect(sectionNodes(result).filter((node) => "heading" in node)).toEqual([
      { heading: "Start", icon: "lightbulb" },
      { heading: "API", icon: "plug", depth: 1 },
      { heading: "More", icon: "flag" },
      { heading: "Odd" },
    ]);
    expect(result.report.skipped.items.map((item) => item.detail)).toEqual(['icon "no-such-icon"']);
  });

  it("makes a section of a tab that owns its first path segment", () => {
    const result = site(
      { tabs: [{ tab: "Guides", groups: [{ group: "G", pages: ["intro"] }] }, { tab: "API", pages: ["api-reference/a", "api-reference/b"] }] },
      pages("intro", "api-reference/a", "api-reference/b"),
    );
    expect(result.sections.map(({ slug, label }) => [slug, label])).toEqual([["default", "Guides"], ["api-reference", "API"]]);
    expect(sectionNodes(result, "api-reference")).toHaveLength(2);
  });

  it("makes a section of every tab, also when its pages sit below other paths", () => {
    const result = site(
      {
        tabs: [
          { tab: "Guides", groups: [{ group: "G", pages: ["guide/a"] }] },
          { tab: "More", groups: [{ group: "M", pages: ["guide/b", "other/c"] }] },
          { tab: "Bad_Slug", pages: ["Bad_Slug/d"] },
          { tab: "More", pages: ["more/e"] },
        ],
      },
      pages("guide/a", "guide/b", "other/c", "Bad_Slug/d", "more/e"),
    );
    expect(result.sections).toEqual([
      { slug: "default", label: "Guides", nodes: [{ heading: "G" }, { title: "a", href: "/guide/a" }] },
      { slug: "more-2", label: "More", nodes: [{ heading: "M" }, { title: "b", href: "/guide/b" }, { title: "c", href: "/other/c" }] },
      { slug: "bad-slug", label: "Bad_Slug", nodes: [{ title: "d", href: "/Bad_Slug/d" }] },
      // Its pages own `/more`, so it keeps that path, and the other "More" takes a number.
      { slug: "more", label: "More", nodes: [{ title: "e", href: "/more/e" }] },
    ]);
  });

  it("keeps the home page in the default section", () => {
    const result = site({ tabs: [{ tab: "API", pages: ["api/a"] }, { tab: "Home", pages: ["index", "home/x"] }] }, pages("index", "api/a", "home/x"));
    expect(result.homePage).toBeUndefined();
    expect(sectionNodes(result).some((node) => "href" in node && node.href === "/")).toBe(true);
    expect(result.sections.map((section) => section.slug)).toEqual(["default", "api"]);
  });

  it("reads menus, dropdowns, products and anchors", () => {
    const result = site(
      {
        tabs: [{ tab: "Products", menu: [{ item: "One", groups: [{ group: "G", pages: ["one/a"] }] }, { item: "Two", dropdowns: [{ dropdown: "D", pages: ["two/b"] }] }] }],
        global: { anchors: [{ anchor: "Blog", href: "https://acme.com/blog" }] },
      },
      pages("one/a", "two/b"),
    );
    expect(sectionNodes(result)).toEqual([
      { heading: "One" },
      { heading: "G", depth: 1 },
      { title: "a", href: "/one/a", depth: 1 },
      { heading: "Two" },
      { heading: "D", depth: 1 },
      { title: "b", href: "/two/b", depth: 1 },
    ]);
    expect(result.report.skipped.items[0]).toMatchObject({ detail: "Blog: https://acme.com/blog" });
    const products = site({ products: [{ product: "P1", pages: ["x/a"] }, { product: "P2", tabs: [{ tab: "T", pages: ["x/b"] }] }] }, pages("x/a", "x/b"));
    expect(products.sections.map(({ slug, label }) => [slug, label])).toEqual([["default", "P1"], ["p2", "P2"]]);
    expect(products.sections[1]!.nodes.filter((node) => "heading" in node)).toEqual([{ heading: "T" }]);
  });

  it("makes sections of the tabs inside the only anchor, as Mintlify shows them in the top bar", () => {
    const result = site(
      {
        anchors: [
          { anchor: "Documentation", icon: "book", tabs: [{ tab: "Start", pages: ["index"] }, { tab: "Guides", pages: ["guides/a"] }, { tab: "API", pages: ["api/a"] }] },
          { anchor: "Blog", href: "https://acme.com/blog" },
        ],
      },
      pages("index", "guides/a", "api/a"),
    );
    expect(result.sections.map(({ slug, label }) => [slug, label])).toEqual([["default", "Start"], ["guides", "Guides"], ["api", "API"]]);
    expect(result.report.skipped.items.map((item) => item.detail)).toEqual(["1 tab icon", "Blog: https://acme.com/blog"]);

    const twoAnchors = site(
      { anchors: [{ anchor: "Docs", tabs: [{ tab: "Guides", pages: ["guides/a"] }] }, { anchor: "API", pages: ["api/a"] }] },
      pages("guides/a", "api/a"),
    );
    expect(twoAnchors.sections.map(({ slug }) => slug)).toEqual(["default", "api"]);
    expect(sectionNodes(twoAnchors).filter((node) => "heading" in node)).toEqual([{ heading: "Guides" }]);
  });

  it("lists a page of two tabs in the first one, and reports the other", () => {
    const result = site({ tabs: [{ tab: "Start", pages: ["index"] }, { tab: "Platform", pages: ["platform/a", "shared"] }, { tab: "Open Source", pages: ["oss/a", "shared"] }] }, pages("index", "platform/a", "oss/a", "shared"));
    expect(result.sections.map(({ slug, nodes }) => [slug, nodes.map((node) => ("href" in node ? node.href : ""))])).toEqual([
      ["default", ["/"]],
      ["platform", ["/platform/a", "/shared"]],
      ["oss", ["/oss/a"]],
    ]);
    expect(result.report.skipped.items).toContainEqual(
      expect.objectContaining({ href: "/shared", detail: "Tab Open Source", message: "The old site also lists this page in this tab. Doxa lists it once, in the tab Platform." }),
    );
  });

  it("takes the default language and version, and reports the others", () => {
    const languages = site(
      { languages: [{ language: "es", pages: ["es/a"] }, { language: "en", pages: ["a"] }] },
      pages("a", "es/a", "es/unlisted"),
    );
    expect(languages.pages.map((page) => page.href)).toEqual(["/a"]);
    expect(languages.redirects).toEqual([{ from: "/es/*", to: "/*" }]);
    expect(languages.report.skipped.items[0]!.detail).toBe("Language es, 1 pages");

    const versions = site({ versions: [{ version: "v1", pages: ["v1/a"] }, { version: "v2", default: true, pages: ["v2/a"] }] }, pages("v1/a", "v2/a"));
    expect(versions.pages.map((page) => page.href).sort()).toEqual(["/v1/a", "/v2/a"]);
    expect(sectionNodes(versions)).toEqual([{ title: "a", href: "/v2/a" }]);
  });

  it("follows $ref, and reads comments and trailing commas", () => {
    const result = convert({
      "docs.json": '{\n // menu\n "name": "A // B", /* x */ "navigation": {"$ref": "./nav/menu.json"},\n}',
      "nav/menu.json": '{"groups": [{"$ref": "../nav/group.json"},]}',
      "nav/group.json": '{"group": "G", "pages": ["a"]}',
      ...pages("a"),
    });
    expect(result.branding.name).toBe("A // B");
    expect(sectionNodes(result)).toEqual([{ heading: "G" }, { title: "a", href: "/a" }]);
  });

  it("reads the older mint.json", () => {
    const result = convert({
      "mint.json": JSON.stringify({
        name: "Old", primaryTab: { name: "Guides" }, tabs: [{ name: "API", url: "api" }], anchors: [{ name: "Chat", url: "https://chat.acme.com" }],
        versions: ["v2", "v1"],
        navigation: [{ group: "G", pages: ["a"] }, { group: "E", pages: ["api/x"] }, { group: "Before", version: "v1", pages: ["v1/a"] }],
      }),
      ...pages("a", "api/x", "v1/a"),
    });
    expect(result.sections.map(({ slug, label }) => [slug, label])).toEqual([["default", "Guides"], ["api", "API"]]);
    expect(result.pages.map((page) => page.href)).toContain("/v1/a");
    expect(result.report.skipped.items.map((item) => item.detail)).toEqual(["Version v1, 1 pages", "Chat: https://chat.acme.com"]);
  });

  it("makes the menu from the folders when the config lists no page", () => {
    expect(sectionNodes(site({ anchors: [] }, pages("zebra", "index", "how-to/b", "how-to/a")))).toEqual([
      { title: "index", href: "/" },
      { title: "zebra", href: "/zebra" },
      { heading: "How to" },
      { title: "a", href: "/how-to/a" },
      { title: "b", href: "/how-to/b" },
    ]);
  });

  it("lists a page once, and reports a page that does not exist", () => {
    const result = site({ groups: [{ group: "A", pages: ["a", "gone"] }, { group: "B", pages: ["a"] }] }, pages("a"));
    expect(sectionNodes(result)).toEqual([{ heading: "A" }, { title: "a", href: "/a" }]);
    expect(result.report.brokenLinks.items).toMatchObject([{ sourcePath: "docs.json", detail: "gone" }]);
  });
});

describe("Mintlify navbar and footer", () => {
  it("keeps the links of docs.json", () => {
    const result = site(
      { pages: ["a"], global: { anchors: [{ anchor: "Blog", href: "https://acme.com/blog", icon: "newspaper" }] } },
      pages("a"),
      {
        navbar: { links: [{ label: "Support", href: "mailto:help@acme.com" }, { label: "Start", href: "/a" }, { label: "Old", href: "/gone" }], primary: { type: "button", label: "Sign up", href: "https://acme.com/signup" } },
        footer: { socials: { twitter: "https://x.com/acme", telegram: "https://t.me/acme" }, links: [{ header: "Company", items: [{ label: "About", href: "https://acme.com/about" }] }] },
        banner: { content: "We are **live**" },
      },
    );
    expect(result.links).toEqual({
      navbar: {
        links: [{ label: "Support", href: "mailto:help@acme.com", newTab: true }, { label: "Start", href: "/a" }, { label: "Blog", href: "https://acme.com/blog", newTab: true }],
        cta: { label: "Sign up", href: "https://acme.com/signup", newTab: true },
      },
      footer: { groups: [{ title: "Company", links: [{ label: "About", href: "https://acme.com/about", newTab: true }] }], socials: { x: "https://x.com/acme" } },
    });
    expect(result.report.brokenLinks.items.map((item) => item.detail)).toEqual(["/gone"]);
    expect(result.report.skipped.items.map((item) => item.detail)).toEqual(["Blog: https://acme.com/blog", "telegram: https://t.me/acme", "We are **live**"]);
  });

  it("keeps the links of mint.json", () => {
    const result = convert({
      "mint.json": JSON.stringify({
        name: "Old", navigation: [{ group: "G", pages: ["a"] }], topbarLinks: [{ name: "Email", url: "mailto:a@acme.com" }],
        topbarCtaButton: { type: "github", url: "https://github.com/acme/acme" }, footerSocials: [{ type: "github", url: "https://github.com/acme" }],
      }),
      ...pages("a"),
    });
    expect(result.links).toEqual({
      navbar: { links: [{ label: "Email", href: "mailto:a@acme.com", newTab: true }], github: "https://github.com/acme/acme" },
      footer: { groups: [], socials: { github: "https://github.com/acme" } },
    });
  });
});

describe("Mintlify pages", () => {
  it("imports pages outside the menu, and no snippets or contributor files", () => {
    const result = site(
      { pages: ["a"] },
      { ...pages("a", "deep/hidden-page", "snippets/s", "_drafts/d", "draft/x"), "README.md": "# Repo", "LICENSE.md": "MIT", ".mintignore": "# x\ndraft/\n*.tmp.mdx\n", "b.tmp.mdx": "x" },
    );
    expect(result.pages.map((page) => page.href)).toEqual(["/a", "/deep/hidden-page"]);
    expect(sectionNodes(result)).toHaveLength(1);
  });

  it("answers for both addresses of an index page", () => {
    const result = site({ pages: ["start", "guides/index", "docs/setup"] }, pages("start", "guides/index", "docs/setup"));
    expect(result.pages.map((page) => page.href)).toEqual(["/start", "/guides", "/setup"]);
    expect(result.redirects).toEqual([{ from: "/guides/index", to: "/guides" }]);
    expect(result.oldUrls).toEqual(["/docs/setup", "/guides", "/guides/index", "/start"]);
  });

  it("reads titles, the sidebar title and hidden pages", () => {
    const result = site(
      { pages: ["a", "b", "c", "no-title"] },
      {
        "a.mdx": '---\ntitle: "A: long"\nsidebarTitle: A\nicon: "rocket"\nmode: wide\n"og:title": x\nkeywords: [one, "two, three"]\n---\n# A long\n\nText',
        "b.mdx": "---\ntitle: B\nhidden: true\n---\n# Own heading",
        "c.mdx": "---\ntitle: Link\nurl: https://acme.com\n---",
        "no-title.mdx": "Text",
      },
    );
    expect(sectionNodes(result)).toEqual([{ title: "A", href: "/a", icon: "rocket" }, { title: "No title", href: "/no-title" }]);
    expect(pageAt(result, "/a").content).toBe('---\ntitle: "A: long"\nicon: rocket\nkeywords:\n  - one\n  - two, three\nlayout: wide\n---\n\nText\n');
    expect(pageAt(result, "/b").content).toContain("## Own heading");
    expect(result.report.skipped.items).toMatchObject([{ sourcePath: "c.mdx", detail: "https://acme.com" }]);
  });

  it("does not publish a page for some readers only", () => {
    const result = site({ pages: ["a", "secret"] }, { ...pages("a"), "secret.mdx": "---\ntitle: S\ngroups: [admin]\n---\nSecret" });
    expect(result.pages.map((page) => page.href)).toEqual(["/a"]);
    expect(result.report.skipped.items[0]!.sourcePath).toBe("secret.mdx");
  });
});

describe("Mintlify redirects and branding", () => {
  it("maps wildcards, and reports what Doxa cannot do", () => {
    const result = site({ pages: ["new/a", "b"] }, pages("new/a", "b"), {
      redirects: [
        { source: "/old/:slug*", destination: "/new/:slug*" },
        { source: "/docs/legacy/:path*", destination: "/b" },
        { source: "/one", destination: "/new/a#part" },
        { source: "/b", destination: "/new/a" },
        { source: "/x", destination: "https://acme.com" },
        { source: "/:lang/y", destination: "/b" },
        { source: "/loop", destination: "/pool" },
        { source: "/pool", destination: "/loop" },
      ],
    });
    expect(result.redirects).toEqual([{ from: "/old/*", to: "/new/*" }, { from: "/legacy/*", to: "/b" }, { from: "/one", to: "/new/a" }]);
    expect(result.report.skipped.items.map((item) => item.detail)).toEqual(["/x → https://acme.com", "/:lang/y → /b"]);
    expect(result.oldUrls).toEqual(["/b", "/loop", "/new/a", "/one", "/pool"]);
  });

  it("reads the name, the colors and the pictures", () => {
    const result = convert(
      {
        "docs.json": mintlifyConfig({ pages: ["a"] }, {
          name: "Acme Docs", description: "All of it", colors: { primary: "#0AF", light: "#AABBCC", dark: "red" },
          logo: { light: "/logo/light.svg", dark: "/logo/dark.svg" }, favicon: "/favicon.ico",
        }),
        ...pages("a"),
      },
      { images: { "logo/light.svg": 1, "favicon.ico": 1 } },
    );
    expect(result.branding).toEqual({ name: "Acme Docs", description: "All of it", primaryColor: "#00aaff", primaryColorDark: "#aabbcc", logoLight: "logo/light.svg" });
    expect(result.report.skipped.items.map((item) => item.detail)).toEqual(["/logo/dark.svg", "/favicon.ico"]);
  });
});
