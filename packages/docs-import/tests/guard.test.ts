import { DOCS_CONTENT_MAX_PAGE_BYTES } from "@doxahq/contracts";
import { describe, expect, it } from "vitest";

import { convertDocs } from "../src";
import { bodyOf, convert, mintlifyConfig, pageAt } from "./support";

function mdx(body: string, files: Record<string, string> = {}) {
  return convert({ "docs.json": mintlifyConfig({ pages: ["guide"] }), "guide.mdx": body, ...files });
}

describe("the last guard", () => {
  it.each([
    ["open tags", "<Card><Tabs><Tab title='a'>text <Steps>"],
    ["closing tags only", "</Card></div></Tabs>text"],
    ["braces", "{{{{ text }}} {% hint %} {"],
    ["broken attributes", '<Card title="a href={ b=\'>text</Card>'],
    ["modules", "import x from\nexport const = {\n\ntext"],
    ["fences", "text\n\n````js title=\"a\n```\n~~~"],
    ["controls", "text\u0000\u200b\ufeff\u2028end"],
    ["comments", "text <!-- open\n\n{/* open"],
    ["scripts", "<script>alert(1)</script><style>a{}</style>text"],
    ["dangerous links", "[text](javascript:alert(1)) <a href='javascript:x'>text</a> ![x](javascript:y)"],
  ])("makes a valid page of %s", (_name, source) => {
    // The support helper checks every page with the parser of the renderer.
    expect(bodyOf(mdx(source), "/guide")).toContain("text");
    convert({ "SUMMARY.md": "* [G](guide.md)", "guide.md": source });
  });

  it("removes links and pictures that run code", () => {
    const body = bodyOf(mdx("[text](javascript:alert(1)) <a href='javascript:x'>more</a> ![x](javascript:y) <img src='data:image/png;base64,AAAA' />"), "/guide");
    expect(body).not.toMatch(/javascript:|data:/);
  });

  it("reads config files with anything in them", () => {
    const read = (files: Record<string, string>) => {
      const result = convertDocs({ repository: "acme/handbook", path: null, files, images: {} });
      // This is the answer after an error that nobody caught.
      if (!result.ok) expect(result.message).not.toContain("could not read");
    };
    for (const navigation of [null, 1, "x", [null, 1, [["a"]]], { groups: { a: 1 } }, { tabs: [null, { tab: 1, pages: [{}, 2, ""] }] }, { pages: ["../../etc/passwd", "/", "//x", "guide?x#y"] }]) {
      read({ "docs.json": JSON.stringify({ navigation, redirects: [null, { source: 1 }], colors: 3, logo: [], favicon: {}, name: {} }), "guide.mdx": "Text" });
    }
    for (const yaml of [": : :", "root: [", "root: ../../x", "redirects: 3\nstructure: 4", "&a [*a]"]) {
      read({ ".gitbook.yaml": yaml, "README.md": "# Home", "SUMMARY.md": "* [Home](README.md)" });
    }
  });

  it("is safe with names of object methods", () => {
    const site = convert({ "docs.json": mintlifyConfig({ pages: ["__proto__", "constructor", "toString"] }), "constructor.mdx": "<constructor>Text</constructor>", "toString.mdx": "---\n__proto__: x\n---\n{constructor}", "__proto__.mdx": "[x](/constructor)" });
    expect(site.pages).toHaveLength(3);
  });
});

describe("limits", () => {
  it("cuts a page that is too large after a whole block, and reports it", () => {
    const paragraph = `${"word ".repeat(200)}end`;
    const site = mdx(Array.from({ length: 700 }, () => paragraph).join("\n\n"));
    const { content } = pageAt(site, "/guide");
    expect(Buffer.byteLength(content)).toBeLessThanOrEqual(DOCS_CONTENT_MAX_PAGE_BYTES);
    expect(Buffer.byteLength(content)).toBeGreaterThan(DOCS_CONTENT_MAX_PAGE_BYTES * 0.9);
    expect(content).toMatch(/end\n$/);
    expect(site.report.pagesToCheck.count).toBe(1);
  });

  it("stops snippets that repeat each other", () => {
    const files = Object.fromEntries(Array.from({ length: 12 }, (_, index) => {
      const next = `import N from "/snippets/s${index + 1}.mdx";\n\n${"<N />\n\n".repeat(10)}`;
      return [`snippets/s${index}.mdx`, index === 11 ? "word ".repeat(100) : next];
    }));
    const start = performance.now();
    mdx('import N from "/snippets/s0.mdx";\n\n<N />', files);
    convert({ "SUMMARY.md": "* [G](g.md)", "g.md": '{% include "a.md" %}', "a.md": '{% include "b.md" %}\n\n'.repeat(50), "b.md": '{% include "a.md" %}\n\n'.repeat(50) });
    expect(performance.now() - start).toBeLessThan(10_000);
  });

  it("stops configs and YAML that repeat each other", () => {
    const list = JSON.stringify(Array.from({ length: 20 }, () => ({ $ref: "./nav.json" })));
    const start = performance.now();
    convert({ "docs.json": '{"navigation": {"groups": {"$ref": "./nav.json"}}}', "nav.json": list, "guide.mdx": "Text" });
    const aliases = Array.from({ length: 12 }, (_, index) => `a${index + 1}: &a${index + 1} [${Array(10).fill(`*a${index}`).join(",")}]`);
    mdx(`---\na0: &a0 x\n${aliases.join("\n")}\ntitle: T\n---\n\nText`);
    expect(performance.now() - start).toBeLessThan(5_000);
  });

  it("reads long lines of special characters", () => {
    const start = performance.now();
    for (const part of ["<", "{", "[", "](", "`", "*a", "_", "<a ", "{%", "$", "<!--", "&", "\\", "![", "<Card ", "\t", "{/*", "|"]) {
      mdx(part.repeat(500));
      convert({ "SUMMARY.md": `* [G](g.md)\n${part.repeat(500)}`, "g.md": part.repeat(500) });
    }
    expect(performance.now() - start).toBeLessThan(20_000);
  }, 30_000);

  it("reads tags that are nested very deep", () => {
    mdx(`${"<div>".repeat(2_000)}text${"</div>".repeat(2_000)}`);
    mdx(`${"> ".repeat(2_000)}text`);
    mdx(`${"[".repeat(500)}text${"](/a)".repeat(500)}`);
  });
});
