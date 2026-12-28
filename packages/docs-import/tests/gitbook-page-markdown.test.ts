import { describe, expect, it } from "vitest";

import { siteImageToken } from "../src/site";
import { toRepositoryPage, withoutAgentInstructions, withoutIndexNote } from "../src/site/gitbook/page-markdown";
import type { PageUrlContext } from "../src/site/gitbook/page-urls";
import { SpaceAddress } from "../src/site/gitbook/space-address";

const space = new SpaceAddress("https://docs.example.com", "/guide/");
const pageUrl = new URL("https://docs.example.com/guide/setup/install.md");
const NOTE = "> For the complete documentation index, see [llms.txt](https://docs.example.com/guide/llms.txt). Markdown versions of documentation pages are available by appending `.md` to page URLs; this page is available as [Markdown](https://docs.example.com/guide/setup/install.md).";
const AGENT_PART = [
  "",
  "---",
  "",
  "# Agent Instructions",
  "This documentation is published with GitBook. GitBook is the documentation platform designed so that both humans and AI agents can read it.",
  "",
  "## Querying This Documentation",
  "```",
  "GET https://docs.example.com/guide/setup/install.md?ask=<question>&goal=<user_goal>",
  "```",
].join("\n");

const files: Record<string, string> = { "": "README.md", readme: "README.md", "setup/install": "setup/install.md", "setup/linux": "setup/linux.md", "api/keys": "api/keys.md" };

function context(images: string[] = []): PageUrlContext {
  return {
    pageUrl,
    filePath: "setup/install.md",
    space,
    fileOf: (livePath) => files[livePath],
    imageToken: (url) => {
      const known = images.indexOf(url);
      if (known >= 0) return siteImageToken(known);
      images.push(url);
      return siteImageToken(images.length - 1);
    },
  };
}

const page = (body: string, description?: string, images: string[] = []) =>
  toRepositoryPage(body, { ...context(images), ...(description ? { description } : {}) });

describe("GitBook additions to the .md copy", () => {
  it("drops the index note at the start and the agent part at the end", () => {
    expect(page(`${NOTE}\n\n# Install\n\nText.\n${AGENT_PART}\n`)).toBe("# Install\n\nText.\n");
  });

  it("drops an agent part that gives the query address of the page, also without the GitBook sentence", () => {
    const custom = "\n\n# Agent Instructions\nAsk us.\n\nGET https://docs.example.com/guide/setup/install.md?ask=<question>\n";
    expect(withoutAgentInstructions(`# Install\n\nText.${custom}`, pageUrl)).toBe("# Install\n\nText.\n");
  });

  it("keeps text of the author that looks like the GitBook parts", () => {
    const authorNote = "> For the complete documentation index, ask the team.\n\n# Install\n";
    expect(withoutIndexNote(authorNote)).toBe(authorNote);
    const ownHeading = "# Install\n\nText.\n\n# Agent Instructions\n\nOur agents read the file AGENTS.md.\n";
    expect(withoutAgentInstructions(ownHeading, pageUrl)).toBe(ownHeading);
    const inCode = "# Install\n\n```markdown\n---\n\n# Agent Instructions\nThis documentation is published with GitBook.\n```\n";
    expect(withoutAgentInstructions(inCode, pageUrl)).toBe(inCode);
    const noteLater = `# Install\n\n${NOTE}\n`;
    expect(withoutIndexNote(noteLater)).toBe(noteLater);
  });

  it("moves the description line into the frontmatter, as in a repository", () => {
    expect(page(`${NOTE}\n\n# Install\n\nGet it running: in *5* minutes\n\nText.\n`, "Get it running: in *5* minutes")).toBe(
      "---\ndescription: \"Get it running: in *5* minutes\"\n---\n\n# Install\n\nText.\n",
    );
  });

  it("reads a description that llms.txt cut, and removes Markdown escapes", () => {
    const long = `${"A long description of the page ".repeat(7)}that goes on`;
    const cut = long.slice(0, 200);
    expect(page(`# Install\n\n${long.replace("page", "page\\_one")}\n\nText.\n`, cut.replace("page", "page_one"))).toContain(`description: ${long.replace("page", "page_one")}\n`);
  });

  it("keeps the first paragraph when it is not the description", () => {
    expect(page("# Install\n\nThe first paragraph.\n\nText.\n", "Something else")).toBe("# Install\n\nThe first paragraph.\n\nText.\n");
    expect(page("# Install\n\nThe first paragraph.\n")).toBe("# Install\n\nThe first paragraph.\n");
  });
});

describe("Images of the .md copy", () => {
  it("turns the images that GitBook keeps into tokens, once per address", () => {
    const upload = "https://3774722080-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2Fabc%2Fuploads%2Fshot.png?alt=media";
    const images: string[] = [];
    const result = page(
      [
        `<figure><img src="${upload}" alt="A shot"><figcaption><p>Shot</p></figcaption></figure>`,
        "",
        `![Again](${upload}) and ![Proxy](/guide/~gitbook/image?url=https%3A%2F%2Fx.png) and ![Relative](../pics/a.png)`,
        "",
        '<picture><source srcset="https://files.gitbook.com/v0/b/gitbook-x-prod.appspot.com/o/dark.svg?alt=media" media="(prefers-color-scheme: dark)"><img src="https://files.gitbook.com/v0/b/gitbook-x-prod.appspot.com/o/light.svg?alt=media&#x26;token=1"></picture>',
      ].join("\n"),
      undefined,
      images,
    );
    expect(images).toEqual([
      upload,
      "https://docs.example.com/guide/~gitbook/image?url=https%3A%2F%2Fx.png",
      "https://docs.example.com/guide/pics/a.png",
      "https://files.gitbook.com/v0/b/gitbook-x-prod.appspot.com/o/dark.svg?alt=media",
      "https://files.gitbook.com/v0/b/gitbook-x-prod.appspot.com/o/light.svg?alt=media&token=1",
    ]);
    expect(result).toBe(
      [
        `<figure><img src="${siteImageToken(0)}" alt="A shot"><figcaption><p>Shot</p></figcaption></figure>`,
        "",
        `![Again](${siteImageToken(0)}) and ![Proxy](${siteImageToken(1)}) and ![Relative](${siteImageToken(2)})`,
        "",
        `<picture><source srcset="${siteImageToken(3)}" media="(prefers-color-scheme: dark)"><img src="${siteImageToken(4)}"></picture>`,
      ].join("\n"),
    );
  });

  it("keeps images of other sites, embeds, data URLs and code as they are", () => {
    const source = [
      "![Logo](https://cdn.other.com/logo.png)",
      '{% embed url="https://www.youtube.com/watch?v=1" %}',
      "![Inline](data:image/png;base64,AAAA)",
      "`![In code](https://3774722080-files.gitbook.io/x.png)`",
      "```html",
      '<img src="https://3774722080-files.gitbook.io/y.png">',
      "```",
    ].join("\n");
    const images: string[] = [];
    expect(page(source, undefined, images)).toBe(source);
    expect(images).toEqual([]);
  });

  it("takes the cover of a card, a link to an image file of GitBook, as an image", () => {
    const cover = "https://1050631731-files.gitbook.io/~/files/v0/b/gitbook-x-prod.appspot.com/o/spaces%2Fx%2Fuploads%2Fcover.png?alt=media";
    const images: string[] = [];
    const result = page(`<td><a href="${cover}">cover.png</a></td><td><a href="https://files.gitbook.com/report.pdf">PDF</a></td>`, undefined, images);
    expect(result).toBe(`<td><a href="${siteImageToken(0)}">cover.png</a></td><td><a href="https://files.gitbook.com/report.pdf">PDF</a></td>`);
    expect(images).toEqual([cover]);
  });
});

describe("Links of the .md copy", () => {
  it("turns links to pages of the space into relative file paths, with their anchors", () => {
    const source = [
      "See [Linux](https://docs.example.com/guide/setup/linux.md#steps), [keys](/guide/api/keys), [home](https://docs.example.com/guide/readme.md) and [root](https://docs.example.com/guide).",
      "",
      '<a href="https://docs.example.com/guide/api/keys.md">Keys</a> and [self](https://docs.example.com/guide/setup/install.md#top).',
      "",
      "[![Badge](https://img.shields.io/x.svg)](https://docs.example.com/guide/api/keys.md)",
      "",
      "[ref]: https://docs.example.com/guide/api/keys.md",
    ].join("\n");
    expect(page(source)).toBe(
      [
        "See [Linux](linux.md#steps), [keys](../api/keys.md), [home](../README.md) and [root](../README.md).",
        "",
        '<a href="../api/keys.md">Keys</a> and [self](install.md#top).',
        "",
        "[![Badge](https://img.shields.io/x.svg)](../api/keys.md)",
        "",
        "[ref]: ../api/keys.md",
      ].join("\n"),
    );
  });

  it("keeps links to other sites, other spaces, unknown pages, anchors and code", () => {
    const source = [
      "[Other](https://other.com/guide/setup/linux.md) [Space](https://docs.example.com/api/keys.md) [Unknown](https://docs.example.com/guide/missing.md) [Anchor](#steps)",
      "`[code](https://docs.example.com/guide/api/keys.md)` [Mail](mailto:team@example.com)",
    ].join("\n");
    expect(page(source)).toBe(source);
  });

  it("gives a link block with a GitBook page id the address of the link inside it", () => {
    const source = '{% content-ref url="/pages/xm6T8EpV4FqtdPLzZ8qN" %}\n[Keys](https://docs.example.com/guide/api/keys.md)\n{% endcontent-ref %}';
    expect(page(source)).toBe('{% content-ref url="../api/keys.md" %}\n[Keys](../api/keys.md)\n{% endcontent-ref %}');
  });
});

describe("Hostile .md copies", () => {
  it("stays fast on long lines that almost match", () => {
    const inputs = [
      `# T\n\n${"a ".repeat(200_000)}\nnext\n`,
      "[".repeat(100_000),
      "![a](".repeat(30_000),
      `[${"x".repeat(900)}](`.repeat(200),
      "<img src=\"".repeat(30_000),
      `<a ${"href='x' ".repeat(20_000)}`,
      `{% content-ref url="${"/pages/a".repeat(10_000)}`,
      "\n# Agent Instructions\n".repeat(20_000),
      `[a]: ${"https://docs.example.com/guide/x ".repeat(10_000)}`,
    ];
    for (const input of inputs) {
      const started = Date.now();
      page(input, "a a a");
      expect(Date.now() - started, input.slice(0, 20)).toBeLessThan(1_500);
    }
  });
});
