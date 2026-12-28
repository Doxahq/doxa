import { describe, expect, it } from "vitest";

import { convertDocs } from "../src";
import { mintlifyConfig } from "./support";

function convert(pageHrefs?: Record<string, string>) {
  const files = {
    "docs.json": mintlifyConfig({ pages: ["index", "guide", "api/start"] }),
    "index.mdx": "---\ntitle: Home\n---\n\nHome",
    "guide.mdx": "---\ntitle: Guide\n---\n\nSee [start](/api/start).",
    "api/start.mdx": "---\ntitle: Start\n---\n\nStart",
  };
  const result = convertDocs({ repository: "acme/docs", path: null, files, images: {}, ...(pageHrefs ? { pageHrefs } : {}) });
  if (!result.ok) throw new Error(result.message);
  return result.site;
}

describe("Mintlify pages read from a live site", () => {
  it("keep the URL that the live site gave them, and the file URL leads there", () => {
    const site = convert({ "guide.mdx": "/guides/intro", "api/start.mdx": "/api/start" });
    expect(site.pages.map(({ href }) => href)).toEqual(["/", "/guides/intro", "/api/start"]);
    expect(site.redirects).toContainEqual({ from: "/guide", to: "/guides/intro" });
    expect(site.oldUrls).toEqual(expect.arrayContaining(["/guides/intro", "/guide"]));
    expect(site.pages[1]!.content).toContain("[start](/api/start)");
  });

  it("keep the order of the file rules when the live URL is one of them", () => {
    expect(convert({ "index.mdx": "/index" }).pages[0]!.href).toBe("/");
  });

  it("change nothing without live URLs", () => {
    expect(convert()).toEqual(convert({}));
  });
});
