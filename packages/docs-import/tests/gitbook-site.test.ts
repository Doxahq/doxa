import { describe, expect, it } from "vitest";

import { bodyOf, convert, pageAt, sectionNodes, type Files } from "./support";

function site(summary: string, files: Files = {}) {
  const pages: Files = {};
  for (const [, path] of summary.matchAll(/\]\(<?([^)<>"\s#]+\.md)/g)) pages[path!] ??= `# ${path}\n\nText of ${path}.`;
  return convert({ "SUMMARY.md": summary, ...pages, ...files });
}

const urls = (summary: string, files?: Files) => site(summary, files).pages.map((page) => page.href);

describe("GitBook addresses", () => {
  it("joins the group, the parents and the file name", () => {
    expect(urls(`# Table of contents

* [Home](README.md)

## Getting Started & More

* [Install](setup/install.md)
  * [On Linux](deep/folder/linux.md)
* [Guides](guides/README.md)
  * [First](guides/first.md)
`)).toEqual([
      "/",
      "/getting-started-and-more/install",
      "/getting-started-and-more/install/linux",
      "/getting-started-and-more/guides",
      "/getting-started-and-more/guides/first",
    ]);
  });

  it("keeps underscores and digits, and uses small letters", () => {
    expect(urls("* [A](CODE_OF_CONDUCT.md)\n* [B](01-Intro.md)\n* [C](<What is it?.md>)".replace("<What is it?.md>", "what.is.it.md")))
      .toEqual(["/code_of_conduct", "/01-intro", "/what-is-it"]);
  });

  it("ends the group at a line, and reads smaller headings", () => {
    expect(urls("## One\n\n* [A](a.md)\n\n### Two?\n* [B](b.md)\n\n***\n\n* [C](c.md)")).toEqual(["/one/a", "/two/b", "/c"]);
  });

  it("uses the explicit id of a group", () => {
    expect(urls('## <a href="#ref" id="ref"></a>Reference guides\n\n* [A](a.md)')).toEqual(["/ref/a"]);
  });

  it("takes an entry without a link for a parent, and its address opens the first page below", () => {
    const result = site("## Learn\n\n* Class & style\n  * [A](a.md)\n  * [B](b.md)");
    expect(result.pages.map((page) => page.href)).toEqual(["/learn/class-and-style/a", "/learn/class-and-style/b"]);
    expect(result.redirects).toContainEqual({ from: "/learn/class-and-style", to: "/learn/class-and-style/a" });
    expect(result.oldUrls).toContain("/learn/class-and-style");
    expect(sectionNodes(result)).toEqual([
      { heading: "Learn" },
      { heading: "Class & style", depth: 1 },
      { title: "A", href: "/learn/class-and-style/a", depth: 1 },
      { title: "B", href: "/learn/class-and-style/b", depth: 1 },
    ]);
  });

  it("numbers a second page with the same address", () => {
    expect(urls("* [A](x/page.md)\n* [B](y/page.md)\n* [C](z/page.md)")).toEqual(["/page", "/page-1", "/page-2"]);
  });

  it("gives a file that is listed twice one page", () => {
    const result = site("* [A](a.md)\n* [B](b.md)\n* [A again](a.md)\n  * [C](c.md)");
    expect(result.pages.map((page) => page.href)).toEqual(["/a", "/b", "/a/c"]);
    expect(sectionNodes(result)).toEqual([
      { title: "A", href: "/a" },
      { title: "B", href: "/b" },
      { heading: "A again", depth: 1 },
      { title: "C", href: "/a/c", depth: 1 },
    ]);
  });

  it("does not count the address of a plain file path as an old address", () => {
    const result = site("## Group\n\n* [A](folder/a.md)");
    expect(result.oldUrls).toEqual(["/group/a"]);
  });

  it("drops a first segment docs, because Doxa opens /docs/page at /page", () => {
    const result = site("## Docs\n\n* [Page](page.md)");
    expect(result.pages.map((page) => page.href)).toEqual(["/page"]);
    expect(result.oldUrls).toEqual(["/docs/page"]);
  });

  it("moves an address that Doxa uses itself, and reports it", () => {
    const result = site("## Assets\n\n* [Logo](logo.md)\n\n## Docs\n\n* [Page](page.md)");
    expect(result.pages.map((page) => page.href)).toEqual(["/assets-pages/logo", "/page"]);
    expect(result.redirects).toContainEqual({ from: "/assets/logo", to: "/assets-pages/logo" });
    expect(result.oldUrls).toEqual(["/assets/logo", "/docs/page"]);
    expect(result.report.skipped.items.map((item) => item.detail)).toContain("/assets/logo");
  });
});

describe("GitBook table of contents", () => {
  it("nests pages, and uses the short title of a link", () => {
    const result = site('* [Install \\[Beta\\]](a.md "Setup")\n  * [Linux](b.md)\n    * [Arch](c.md)');
    expect(sectionNodes(result)).toEqual([
      { title: "Setup", href: "/a" },
      { title: "Linux", href: "/a/b", depth: 1 },
      { title: "Arch", href: "/a/b/c", depth: 2 },
    ]);
  });

  it("reports links to other sites and missing files", () => {
    const { report } = site("* [Blog](https://blog.example.com)\n* [A](a.md)\n* [Gone](gone.txt)");
    expect(report.skipped.items[0]).toMatchObject({ detail: "Blog: https://blog.example.com" });
    expect(report.brokenLinks.items[0]).toMatchObject({ sourcePath: "SUMMARY.md", detail: "gone.txt" });
  });

  it("moves a sidebar link to another site into the navbar", () => {
    const result = convert({ "SUMMARY.md": "* [A](a.md)\n* [Blog](https://blog.example.com)", "a.md": "# A" });
    expect(result.links?.navbar.links).toEqual([{ label: "Blog", href: "https://blog.example.com", newTab: true }]);
  });

  it("puts the readme first when the table of contents leaves it out", () => {
    const result = site("* [A](a.md)", { "README.md": "# Welcome\n\nHi" });
    expect(sectionNodes(result)[0]).toEqual({ title: "Welcome", href: "/" });
  });

  it("keeps a hidden page out of the sidebar", () => {
    const result = site("* [A](a.md)\n* [B](b.md)", { "b.md": "---\nhidden: true\n---\n# B\n\nSecret link" });
    expect(sectionNodes(result)).toEqual([{ title: "A", href: "/a" }]);
    expect(pageAt(result, "/b").content).toContain("Secret link");
  });

  it("makes the tree from folders without SUMMARY.md", () => {
    const result = convert({
      ".gitbook.yaml": "root: ./docs/",
      "docs/README.md": "# Welcome",
      "docs/api/README.md": "# API",
      "docs/api/users.md": "# Users",
      "docs/my-guides/first.md": "Text",
      "docs/.gitbook/includes/x.md": "Snippet",
    });
    expect(sectionNodes(result)).toEqual([
      { title: "Welcome", href: "/" },
      { title: "API", href: "/api" },
      { title: "Users", href: "/api/users", depth: 1 },
      { heading: "My guides", depth: 1 },
      { title: "First", href: "/my-guides/first", depth: 1 },
    ]);
  });

  it("opens the first page when no page has the address /", () => {
    expect(site("* [A](a.md)").homePage).toBe("/a");
    expect(site("* [Home](README.md)").homePage).toBeUndefined();
  });
});

describe(".gitbook.yaml", () => {
  it("reads the folders and the file names, with stray characters in the file", () => {
    const result = convert({
      ".gitbook.yaml": "\uFEFF---\nroot:   ./docs/\u200B\n\nstructure:\n  readme: welcome.md\n  summary: ./TOC.md\n",
      "docs/TOC.md": "* [Welcome](welcome.md)\n* [A](a.md)",
      "docs/welcome.md": "# Acme",
      "docs/a.md": "# A",
    });
    expect(result.pages.map((page) => page.href)).toEqual(["/", "/a"]);
    expect(result.branding.name).toBe("Acme");
  });

  it("turns redirects into Doxa redirects, and reports the ones without a target", () => {
    const result = convert({
      ".gitbook.yaml": "root: ./\nredirects:\n  old/page: guides/new.md\n  /older/: ./guides/new.md\n  gone: missing.md\n  blog: https://example.com\n  guides/new: a.md\n",
      "SUMMARY.md": "## Guides\n\n* [New](guides/new.md)\n* [A](a.md)",
      "guides/new.md": "# New", "a.md": "# A",
    });
    expect(result.redirects).toEqual([{ from: "/old/page", to: "/guides/new" }, { from: "/older", to: "/guides/new" }]);
    expect(result.oldUrls).toEqual(["/guides/a", "/guides/new", "/old/page", "/older"]);
    expect(result.report.skipped.items.map((item) => item.detail)).toEqual(["gone → missing.md", "blog → https://example.com"]);
  });
});

describe("GitBook pages", () => {
  it("shows the tags of a page above its text", () => {
    const result = convert({
      ".gitbook.yaml": "root: ./docs",
      "docs/SUMMARY.md": "* [A](a.md)\n* [B](b.md)",
      "docs/.gitbook/tags.yaml": "- tag: team\n  label: Team plan\n  icon: users\n  color: blue\n- tag: beta\n",
      "docs/a.md": "---\ntags:\n  - team\n  - beta\n  - unknown\n---\n\n# A\n\nText",
      "docs/b.md": "---\ntags: [team]\nlayout:\n  tags:\n    visible: false\n---\n\n# B\n\nText",
    });
    expect(bodyOf(result, "/a")).toBe('<Badge color="blue" icon="users">Team plan</Badge> <Badge>beta</Badge>\n\nText');
    expect(bodyOf(result, "/b")).toBe("Text");
  });

  it("takes the title from the table of contents, as GitBook does, and the description and the icon from the page", () => {
    const result = site("* [Short](a.md)", {
      "a.md": '---\ndescription: >-\n  Two lines of\n  "text"\nicon: bolt\nlayout:\n  title:\n    visible: true\n---\n\n# The *full* title\n\nBody',
    });
    expect(pageAt(result, "/a").content).toBe(
      '---\ntitle: Short\ndescription: \'Two lines of "text"\'\nicon: zap\n---\n\nBody\n',
    );
    expect(sectionNodes(result)).toEqual([{ title: "Short", href: "/a", icon: "zap" }]);
  });

  it("shows the cover above the text, unless GitBook hides it", () => {
    const page = (layout: string) => convert(
      { "SUMMARY.md": "* [A](a.md)", "a.md": `---\ndescription: Short text\ncover: .gitbook/assets/c.png\n${layout}---\n\n# A\n\nText` },
      { images: { ".gitbook/assets/c.png": 1 } },
    ).pages[0]!.content;
    expect(page("")).toBe("---\ntitle: A\ndescription: Short text\n---\n\n![](/__doxa-import-image/0#width=100%25)\n\nText\n");
    expect(page("layout:\n  cover:\n    visible: false\n  description:\n    visible: false\n")).toBe("---\ntitle: A\n---\n\nText\n");
  });

  it("drops an icon that Doxa does not have", () => {
    const result = site("* [A](a.md)", { "a.md": "---\nicon: made-up-icon\n---\n# A" });
    expect(pageAt(result, "/a").content).not.toContain("icon");
  });

  it("uses the title of the table of contents when the page has none", () => {
    expect(pageAt(site("* [From the menu](a.md)", { "a.md": "Text" }), "/a").title).toBe("From the menu");
    expect(bodyOf(site("* [A](a.md)", { "a.md": "" }), "/a")).toBe("");
  });
});
