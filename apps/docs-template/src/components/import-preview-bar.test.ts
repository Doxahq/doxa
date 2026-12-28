import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ImportPreviewBar } from "./import-preview-bar";

describe("import preview bar", () => {
  it("names the repository, says it is a copy, and links to the import", () => {
    const html = renderToStaticMarkup(
      createElement(ImportPreviewBar, { repository: "acme/docs.site" })
    );
    const text = html.replace(/<[^>]+>/g, "");

    expect(text).toContain("Preview of acme/docs.site on Doxa.");
    expect(text).toContain("This is a copy, not the official docs.");
    expect(html).toContain('href="https://doxa.so/import?repo=acme/docs.site"');
  });
});
