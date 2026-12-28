import { describe, expect, it } from "vitest";

import { convertDocs, isConverterImageFile, isConverterTextFile } from "../src";
import { convert, mintlifyConfig, pageAt, type Files } from "./support";

const run = (files: Files, path: string | null = null) => convertDocs({ repository: "acme/handbook", path, files, images: {} });

describe("finding the docs", () => {
  it("answers that no docs exist", () => {
    expect(run({ "README.md": "# Hello" })).toMatchObject({ ok: false, code: "docs_not_found" });
    expect(run({})).toMatchObject({ ok: false, code: "docs_not_found" });
  });

  it.each([
    ["Docusaurus", { "website/docusaurus.config.ts": "export default {}" }],
    ["MkDocs", { "mkdocs.yml": "site_name: x" }],
    ["VitePress", { "docs/.vitepress/config.mts": "" }],
    ["Starlight", { "package.json": '{"dependencies":{"@astrojs/starlight":"1"}}' }],
    ["Nextra", { "docs/theme.config.jsx": "" }],
    ["Sphinx", { "docs/conf.py": "" }],
    ["mdBook", { "book.toml": "" }],
  ])("names %s in the message", (tool, files) => {
    const result = run({ "docs/index.md": "# Hi", ...files } as Files);
    expect(result).toMatchObject({ ok: false, code: "docs_tool_unsupported" });
    expect(!result.ok && result.message).toContain(tool);
  });

  it("does not take the leftovers of GitBook or Mintlify for the docs", () => {
    expect(run({ ".gitbook.yaml": "root: ./", "README.md": "# Hi", "website/docusaurus.config.js": "", "website/docs/a.md": "# A" }))
      .toMatchObject({ code: "docs_tool_unsupported" });
    expect(run({ "docs.json": mintlifyConfig({ pages: ["gone"] }), "mkdocs.yml": "", "docs/a.md": "# A" }))
      .toMatchObject({ code: "docs_tool_unsupported" });
  });

  it("takes the docs nearest to the root and reports the others", () => {
    const site = convert({
      "docs/SUMMARY.md": "* [Main](README.md)",
      "docs/README.md": "# Main",
      "docs/v1/old/SUMMARY.md": "* [Old](README.md)",
      "docs/v1/old/README.md": "# Old",
    });
    expect(site.report.docsPath).toBe("docs");
    expect(site.report.skipped.items.map((item) => item.sourcePath)).toContain("docs/v1/old/SUMMARY.md");
  });

  it("uses the folder that the person chose", () => {
    const files = {
      "SUMMARY.md": "* [Main](README.md)", "README.md": "# Main",
      "api/docs.json": mintlifyConfig({ pages: ["start"] }), "api/start.mdx": "Hi",
    };
    expect(convert(files).tool).toBe("gitbook");
    expect(convert(files, { path: "/api/" })).toMatchObject({ tool: "mintlify", report: { docsPath: "api" } });
    expect(run(files, "elsewhere")).toMatchObject({ ok: false, code: "docs_not_found" });
  });

  it("takes the docs around a folder that holds no docs of its own", () => {
    const files = { "docs/SUMMARY.md": "* [Main](README.md)\n* [One](guides/one.md)", "docs/README.md": "# Main", "docs/guides/one.md": "# One" };
    expect(convert(files, { path: "docs/guides" }).report.docsPath).toBe("docs");
  });

  it("reads the text files that it needs, and no build output", () => {
    for (const path of ["a.md", "docs/a.MDX", ".gitbook.yaml", "docs.json", "snippets/x.jsx", "book.toml", ".mintignore", "site/docusaurus.config.ts"]) {
      expect(isConverterTextFile(path), path).toBe(true);
    }
    for (const path of ["src/main.ts", "node_modules/a/README.md", ".github/README.md", "package-lock.json"]) expect(isConverterTextFile(path), path).toBe(false);
    expect(isConverterImageFile(".gitbook/assets/a b.PNG")).toBe(true);
  });

  it("also answers for a page with the title in the text only", () => {
    const site = convert({ ".gitbook/assets/a.yaml": "", "long.md": "Setext title\n====\n\nText\n\n# Another" });
    expect(pageAt(site, "/long").title).toBe("Setext title");
    expect(pageAt(site, "/long").content).toContain("## Another");
  });
});
