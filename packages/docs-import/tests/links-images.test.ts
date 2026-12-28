import { describe, expect, it } from "vitest";

import { bodyOf, convert, gitbookBody, gitbookPage, mintlifyConfig, pageAt } from "./support";

describe("links", () => {
  it("points links to files and old addresses to the new pages", () => {
    const site = convert({
      "docs/SUMMARY.md": "* [Home](README.md)\n\n## Guides\n\n* [One](a/one.md)\n* [Two](b/README.md)",
      "docs/README.md": "[1](a/one.md) [2](/b/) [3](./b/README.md#some-part) [4](guides/one) [5](a/one.md?x=1#y)",
      "docs/a/one.md": "[home](../README.md) [two](../b) [self](#here)\n\n## Here",
      "docs/b/README.md": "## Some <b>part</b>",
    });
    expect(bodyOf(site, "/")).toBe("[1](/guides/one) [2](/guides/b) [3](/guides/b#some-part) [4](/guides/one) [5](/guides/one?x=1#y)");
    expect(bodyOf(site, "/guides/one")).toBe("[home](/) [two](/guides/b) [self](#here)\n\n## Here");
    expect(site.report.brokenLinks.count).toBe(0);
  });

  it("finds the new id of a heading with an old id", () => {
    expect(gitbookBody('[a](#custom) [b](other.md#old-id) [c](other.md#1.-first-step)', { "other.md": '# Other\n\n## New name <a href="#old-id" id="old-id"></a>\n\n## 1. First step' }) ).toContain(
      "[b](/other#new-name) [c](/other#1-first-step)",
    );
  });

  it("keeps the text of a broken link and reports it", () => {
    const site = gitbookPage("See [the page](gone.md), [this](broken-reference) and [that](<../a b.zip>).");
    expect(bodyOf(site, "/guide")).toBe("See the page, this and that.");
    expect(site.report.brokenLinks.items).toMatchObject([{ sourcePath: "guide.md", href: "/guide", detail: "gone.md" }, { detail: "broken-reference" }, { detail: "../a b.zip" }]);
  });

  it("links to a file of the repository that is not a page", () => {
    expect(gitbookBody("[config](deploy/values.yaml)", { "deploy/values.yaml": "a: 1" })).toBe("[config](https://github.com/acme/handbook/blob/HEAD/deploy/values.yaml)");
  });

  it("links to a file above the docs folder, and not to the home page", () => {
    const site = convert({
      ".gitbook.yaml": "root: ./docs/",
      "docs/SUMMARY.md": "* [Home](README.md)\n* [Pulumi](guides/pulumi/README.md)",
      "docs/README.md": "Hi",
      "docs/guides/pulumi/README.md": "[example](../../../examples/pulumi/README.md) [gone](../../../../gone.md)",
      "examples/pulumi/README.md": "# Example",
    });
    expect(bodyOf(site, "/pulumi")).toBe("[example](https://github.com/acme/handbook/blob/HEAD/examples/pulumi/README.md) gone");
  });

  it("links to a folder or a script above the docs folder, as the live docs do", () => {
    const site = convert(
      {
        ".gitbook.yaml": "root: ./docs/",
        "docs/SUMMARY.md": "* [Home](README.md)",
        "docs/README.md": "[example](../examples/pulumi) [script](../scripts/install.sh) [attached](files/a.zip) [gone](../scripts/gone.sh)",
        "examples/pulumi/README.md": "# Example",
      },
      { otherFiles: ["scripts/install.sh", "docs/files/a.zip"] },
    );
    const github = "https://github.com/acme/handbook/blob/HEAD";
    expect(bodyOf(site, "/")).toBe(`[example](${github}/examples/pulumi/README.md) [script](${github}/scripts/install.sh) attached gone`);
    expect(site.report.brokenLinks.items.map(({ detail }) => detail)).toEqual(["files/a.zip", "../scripts/gone.sh"]);
  });

  it("opens the first page of a folder without its own page", () => {
    expect(gitbookBody("[all](topics/)", { "topics/first.md": "# First", "topics/second.md": "# Second" })).toBe("[all](/first)");
    const site = convert({
      "SUMMARY.md": "* [Home](README.md)\n* [First](topics/first.md)",
      "README.md": "[all](topics/)", "topics/README.md": "# Not in the menu", "topics/first.md": "# First",
    });
    expect(bodyOf(site, "/")).toBe("[all](https://github.com/acme/handbook/blob/HEAD/topics/README.md)");
  });

  it("does not write a dangerous address", () => {
    expect(gitbookBody("[x](javascript:alert(1)) <a href='data:text/html,x'>y</a> [mail](mailto:a@b.co)")).toBe("x y [mail](mailto:a@b.co)");
  });

  it("follows a redirect of the source", () => {
    const site = convert({
      "docs.json": mintlifyConfig({ pages: ["a", "b"] }, { redirects: [{ source: "/old", destination: "/b" }] }),
      "a.mdx": "[x](/old) [y](/docs/b)", "b.mdx": "B",
    });
    expect(bodyOf(site, "/a")).toBe("[x](/b) [y](/b)");
  });
});

describe("images", () => {
  it("lists each file once, and decodes its name", () => {
    const site = gitbookPage(
      "![One](.gitbook/assets/a%20b.png)\n\n![Two](<.gitbook/assets/a b.png>)\n\n![Three](./img/C.PNG)\n\n![Far](https://acme.com/x.png)",
      {},
      { ".gitbook/assets/a b.png": 10, "img/c.png": 10 },
    );
    expect(site.images).toEqual([{ sourcePath: ".gitbook/assets/a b.png" }, { sourcePath: "img/c.png" }]);
    expect(bodyOf(site, "/guide")).toBe(
      // GitBook shows the text of an image that stands alone below it.
      [["One", "/__doxa-import-image/0"], ["Two", "/__doxa-import-image/0"], ["Three", "/__doxa-import-image/1"], ["Far", "https://acme.com/x.png"]]
        .map(([alt, url]) => `![${alt}](${url}#width=auto,align=center)\n\n_${alt}_`)
        .join("\n\n"),
    );
  });

  it("keeps the text of an image that it cannot use", () => {
    const site = gitbookPage("![The map](gone.png)\n\n![Movie](big.gif)\n\n![Photo](big.png)\n\n![](data:image/png;base64,AAAA)\n\n![Odd](x.ico)", {}, {
      "big.gif": 3_000_000, "big.png": 3_000_000, "x.ico": 5,
    });
    expect(bodyOf(site, "/guide")).toBe("The map\n\nMovie\n\n![Photo](/__doxa-import-image/0#width=auto,align=center)\n\n_Photo_\n\nOdd");
    expect(site.report.missingImages.items.map((item) => item.detail)).toEqual(["gone.png", "big.gif", "x.ico"]);
  });

  it("finds absolute paths of Mintlify in the docs folder", () => {
    const site = convert({ "docs/docs.json": mintlifyConfig({ pages: ["a"] }), "docs/a.mdx": '![X](/images/x.png) <img src="/images/y.svg" alt="Y" />' }, { images: { "docs/images/x.png": 1, "docs/images/y.svg": 1 } });
    expect(site.images.map((image) => image.sourcePath)).toEqual(["docs/images/x.png", "docs/images/y.svg"]);
    expect(pageAt(site, "/a").content).toContain("![Y](/__doxa-import-image/1#width=auto)");
  });
});
