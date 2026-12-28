import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { LLMS_INDEX_LIMITS, parseLlmsIndex } from "../src/site/gitbook/llms-index";

const site = "https://docs.example.com/guide/";
const parse = (source: string) => parseLlmsIndex(source, `${site}llms.txt`);

describe("llms.txt of a GitBook site", () => {
  it("reads the title, the groups, the pages and their descriptions", () => {
    const index = parseLlmsIndex(readFileSync(new URL("./fixtures/gitbook-nuclear/live/llms.txt", import.meta.url), "utf8"), "https://docs.nuclearplayer.com/nuclear/llms.txt");
    expect(index.title).toBe("Nuclear");
    expect(index.isPartial).toBe(false);
    expect(index.sections.map((section) => section.heading)).toEqual(["Pages"]);
    const [readme, userManual] = index.sections[0]!.entries;
    expect(readme).toEqual({
      title: "Nuclear Documentation",
      url: "https://docs.nuclearplayer.com/nuclear/readme.md",
      description: "Nuclear - Music streaming app for your desktop",
      isIndex: false,
      children: [],
    });
    expect(userManual!.isIndex).toBe(true);
    expect(userManual!.children.map((child) => child.title)).toEqual(["Getting started", "Installation"]);
  });

  it("nests the lists, keeps escaped brackets in a title, and reads an entry without a description", () => {
    const index = parse([
      "# Guide",
      "",
      "## Docs",
      "",
      "- [Content structure](content-structure.md): How it fits",
      "  - [Pages](content-structure/page.md)",
      "    - [Tags \\[new\\]](content-structure/page/tags.md): Labels",
      "- [Last](https://docs.example.com/guide/last.md)",
    ].join("\n"));
    const [structure, last] = index.sections[0]!.entries;
    expect(structure!.url).toBe(`${site}content-structure.md`);
    expect(structure!.children[0]!.description).toBeUndefined();
    expect(structure!.children[0]!.children[0]).toMatchObject({ title: "Tags \\[new\\]", url: `${site}content-structure/page/tags.md`, description: "Labels" });
    expect(last!.url).toBe(`${site}last.md`);
  });

  it("knows the index of a part of a site, and keeps the sections apart", () => {
    const index = parse([
      "# Developers",
      "",
      "> This index lists part of the site. The index for the whole site is at https://docs.example.com/llms.txt.",
      "",
      "## Documentation",
      "- [Home](readme.md)",
      "## Resources",
      "### Changelog",
      "- [Updates](changelog/readme.md)",
    ].join("\n"));
    expect(index.isPartial).toBe(true);
    expect(index.sections.map((section) => [section.heading, section.entries.length])).toEqual([["Documentation", 1], ["Changelog", 1]]);
  });

  it("ignores lists in code, plain list items, and links that are not http", () => {
    const index = parse([
      "# Site",
      "```",
      "- [In code](code.md)",
      "```",
      "- Plain text item",
      "  - [Child of plain text](child.md)",
      "- [Script](javascript:alert(1))",
      "  - [Below script](below.md)",
      "- [Mail](mailto:a@b.c)",
      "- [Kept](kept.md)",
    ].join("\n"));
    expect(index.sections.flatMap((section) => section.entries).map((entry) => entry.title)).toEqual(["Kept"]);
  });

  it("stays bounded on hostile input", () => {
    const deep = Array.from({ length: 40 }, (_unused, depth) => `${"  ".repeat(depth)}- [Level ${depth}](level-${depth}.md)`).join("\n");
    const deepIndex = parse(deep);
    let depth = 0;
    for (let entry = deepIndex.sections[0]!.entries[0]; entry; entry = entry.children[0]) depth += 1;
    expect(depth).toBe(LLMS_INDEX_LIMITS.maxDepth);
    expect(deepIndex.truncated).toBe(true);

    const many = parse(Array.from({ length: LLMS_INDEX_LIMITS.maxEntries + 50 }, (_unused, at) => `- [P${at}](p${at}.md)`).join("\n"));
    expect(many.sections[0]!.entries).toHaveLength(LLMS_INDEX_LIMITS.maxEntries);
    expect(many.truncated).toBe(true);

    const started = Date.now();
    const hostile = parse(`- [${"[".repeat(50_000)}](x.md)\n- [${"a\\".repeat(30_000)}](${"y".repeat(5_000)})\n- [ok](ok.md)`);
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(hostile.sections[0]!.entries.map((entry) => entry.title)).toEqual(["ok"]);
  });
});
