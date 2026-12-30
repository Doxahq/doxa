import { describe, expect, it } from "vitest";

import { tabSectionSlugs } from "../src/sources/tab-sections";

const tab = (title: string | undefined, ...hrefs: string[]) => ({ title, nodes: hrefs.map((href) => ({ title: href, href })) });

describe("tabSectionSlugs", () => {
  it("keeps an own path segment, and gives the other tabs a slug of their title", () => {
    expect(
      tabSectionSlugs(
        [
          tab("Mem0 Platform", "/platform/a", "/core-concepts/b"),
          tab("Integrations", "/integrations"),
          tab("Agent Plugins", "/integrations/claude"),
          tab("Cookbooks", "/cookbooks/a"),
          tab("Release Notes", "/changelog/a"),
        ],
        [{ title: "Intro", href: "/introduction" }],
      ),
    ).toEqual(["mem0-platform", "integrations", "agent-plugins", "cookbooks", "changelog"]);
  });

  it("never takes the slug default, and keeps no path that the default section also uses", () => {
    // `guides` comes from the title: the navigation keeps `/guides` in the default section.
    expect(tabSectionSlugs([tab("Default", "/default/a"), tab("Guides", "/guides/a")], [{ title: "Home", href: "/guides" }])).toEqual(["default-2", "guides"]);
  });

  it("makes a valid, unique slug of any title", () => {
    expect(
      tabSectionSlugs([tab("日本語", "/a"), tab("ドキュメント", "/b"), tab("3D & AR", "/c"), tab("  API_v2 ", "/d"), tab("x".repeat(80), "/e")]),
    ).toEqual(["a", "b", "c", "d", "e"]);
    expect(
      tabSectionSlugs([tab("日本語", "/x/a"), tab("ドキュメント", "/x/b"), tab("3D & AR", "/x/c"), tab("  API_v2 ", "/x/d"), tab("x".repeat(80), "/x/e")]),
    ).toEqual(["section", "section-2", "d-and-ar", "api-v2", "x".repeat(48)]);
  });

  it("leaves a tab without a title or pages to the default section", () => {
    expect(tabSectionSlugs([tab(undefined, "/x/a"), tab(undefined, "/y/a"), tab("Empty"), { title: "Headings", nodes: [{ heading: "Soon" }] }], [{ title: "Home", href: "/x" }])).toEqual([
      null,
      "y",
      null,
      null,
    ]);
  });
});
