import { describe, expect, it } from "vitest";

import { convert, pageAt } from "./support";
import { buildDocsJson } from "../src/site/mintlify/docs-json";
import { navigationPages, pickLanguage } from "../src/site/mintlify/navigation";

const nav = {
  global: { anchors: [{ anchor: "Blog", icon: "newspaper", href: "https://acme.com/blog" }] },
  tabs: [
    {
      tab: "Guides",
      icon: "book",
      groups: [
        {
          group: "Start",
          icon: { name: "rocket", style: "solid" },
          pages: [
            { title: "Intro", href: "/intro", icon: "home" },
            { group: "Nested", root: { title: "SDK", href: "/sdk" }, expanded: true, pages: [{ title: "JS", sidebarTitle: "JavaScript", href: "/sdk/js" }] },
            { title: "Old", href: "/old", version: "v1" },
          ],
        },
      ],
    },
    { tab: "API", href: "https://acme.com/api" },
    { tab: "More", pages: [{ title: "Gone", href: "/gone" }, { title: "Elsewhere", href: "https://other.com" }] },
  ],
};

const paths: Record<string, string> = { "/intro": "intro", "/sdk": "sdk/index", "/sdk/js": "sdk/js", "/old": "old" };

function docsJson(docsConfig: Record<string, unknown> = {}) {
  const text = buildDocsJson({
    nav,
    docsConfig,
    pathOf: (href) => paths[href] ?? null,
    link: (href) => href.replace("https://acme.com/docs", ""),
    image: (address) => (address.startsWith("https://cdn.com/") ? `TOKEN:${address.slice(16)}` : null),
  });
  return JSON.parse(text);
}

describe("buildDocsJson", () => {
  it("writes the menu with file paths in place of the page entries", () => {
    expect(docsJson().navigation).toEqual({
      global: { anchors: [{ anchor: "Blog", icon: "newspaper", href: "https://acme.com/blog" }] },
      tabs: [
        {
          tab: "Guides",
          icon: "book",
          groups: [{ group: "Start", icon: { name: "rocket", style: "solid" }, pages: ["intro", { group: "Nested", root: "sdk/index", expanded: true, pages: ["sdk/js"] }, "old"] }],
        },
        { tab: "API", href: "https://acme.com/api" },
        { tab: "More", pages: ["https://other.com"] },
      ],
    });
  });

  it("copies the settings of the site, with image tokens for the logo and the favicon", () => {
    const config = docsJson({
      name: "Acme",
      description: "Docs",
      colors: { primary: "#112233", light: "#445566" },
      logo: { light: "https://cdn.com/light.svg?x=1", dark: "https://cdn.com/dark.svg", href: "https://acme.com" },
      favicon: "https://cdn.com/favicon.png",
      navbar: { links: [{ label: "Guide", href: "https://acme.com/docs/intro" }], primary: { type: "button", label: "Go", href: "https://app.acme.com" } },
      footer: { socials: { x: "https://x.com/acme" } },
      icons: { library: "lucide" },
      redirects: [{ source: "/a", destination: "/intro" }],
      seo: { ignored: true },
    });
    expect(config).toEqual({
      name: "Acme",
      description: "Docs",
      colors: { primary: "#112233", light: "#445566" },
      icons: { library: "lucide" },
      redirects: [{ source: "/a", destination: "/intro" }],
      logo: { light: "TOKEN:light.svg?x=1", dark: "TOKEN:dark.svg", href: "https://acme.com" },
      favicon: "TOKEN:favicon.png",
      navigation: expect.any(Object),
      navbar: { links: [{ label: "Guide", href: "/intro" }], primary: { type: "button", label: "Go", href: "https://app.acme.com" } },
      footer: { socials: { x: "https://x.com/acme" } },
    });
  });

  it("gives a docs.json that the converter reads", () => {
    const files = {
      "docs.json": JSON.stringify(docsJson({ name: "Acme" })),
      "intro.mdx": "---\ntitle: Intro\n---\n\nHi",
      "sdk/index.mdx": "---\ntitle: SDK\n---\n\nSDK",
      "sdk/js.mdx": "---\ntitle: JS\nsidebarTitle: JavaScript\n---\n\nJS",
      "old.mdx": "---\ntitle: Old\n---\n\nOld",
    };
    const site = convert(files);
    expect(site.sections[0]!.nodes).toEqual([
      { heading: "Start", icon: "rocket" },
      { title: "Intro", href: "/intro" },
      { title: "SDK", href: "/sdk" },
      { title: "JavaScript", href: "/sdk/js", depth: 1 },
      { title: "Old", href: "/old" },
    ]);
    expect(pageAt(site, "/sdk").sourcePath).toBe("sdk/index.mdx");
  });
});

describe("Mintlify menu pages", () => {
  it("lists every page href once, with the title that the menu shows", () => {
    expect([...navigationPages(nav)]).toEqual([
      ["/intro", "Intro"],
      ["/sdk", "SDK"],
      ["/sdk/js", "JavaScript"],
      ["/old", "Old"],
      ["/gone", "Gone"],
    ]);
  });

  it("keeps the default language, else English, else the first", () => {
    const languages = (list: Record<string, unknown>[]) => pickLanguage({ languages: list });
    const picked = languages([{ language: "fr", pages: [] }, { language: "de", default: true, pages: [] }, { language: "en", pages: [] }]);
    expect(picked).toEqual({ nav: { languages: [{ language: "de", default: true, pages: [] }] }, otherLanguages: ["fr", "en"] });
    expect(languages([{ language: "fr" }, { language: "en" }]).otherLanguages).toEqual(["fr"]);
    expect(languages([{ language: "fr" }, { language: "es" }]).otherLanguages).toEqual(["es"]);
  });

  it("stops at a menu nested too deep", () => {
    let deep: Record<string, unknown> = { title: "Deep", href: "/deep" };
    for (let level = 0; level < 40; level += 1) deep = { group: `G${level}`, pages: [deep] };
    expect(navigationPages(deep).size).toBe(0);
  });
});
