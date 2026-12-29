import type { GeneratedPageContent } from "@doxahq/agent";
import { describe, expect, it } from "vitest";

import { adoptedBaseBodies, keepImportedBytes } from "../src/adopted-pages";

const IMPORTED_BODY = "* first item\n* second item\n\n<Card title='Setup' href='/setup' />\n\nRun on port 3000.\n";

function written(content: string): GeneratedPageContent {
  return {
    id: "docs/guide",
    path: "/out/docs/guide.mdx",
    title: "Guide",
    content,
    dependencies: { sourceFilesRead: [], sourceFilesDiscovered: [], sourceEvidenceFiles: [], referencedSymbols: [], referencedRoutes: [] },
    contentHash: "hash",
    pageInputHash: "input",
  };
}

describe("keepImportedBytes", () => {
  it("keeps the frontmatter of the writer, the old bytes of unchanged blocks, and the list of changes at the end", () => {
    const page = written([
      "---\ntitle: Guide\n---\n",
      "- first item\n- second item\n\n<Card title=\"Setup\" href=\"/setup\" />\n\nRun on port 8080.\n",
      "\n{/* doxa-seed-conflicts\n- port 3000 -> port 8080 (src/server.ts)\n*/}\n",
    ].join(""));

    expect(keepImportedBytes(page, IMPORTED_BODY).content).toBe([
      "---\ntitle: Guide\n---\n",
      "* first item\n* second item\n\n<Card title='Setup' href='/setup' />\n\nRun on port 8080.\n",
      "\n{/* doxa-seed-conflicts\n- port 3000 -> port 8080 (src/server.ts)\n*/}\n",
    ].join(""));
  });

  it("leaves a new page as the writer wrote it", () => {
    const page = written("---\ntitle: New\n---\n\nA new page.\n");
    expect(keepImportedBytes(page, undefined)).toBe(page);
  });
});

describe("adoptedBaseBodies", () => {
  it("takes the seed of a first run and the published body of a later one, without frontmatter", () => {
    const bodies = adoptedBaseBodies({
      seedPages: { "docs/a": "Seed text." },
      previousPages: { "docs/b": { content: "---\ntitle: B\n---\nPublished text.", changedSources: [] } },
    });
    expect(Object.fromEntries(bodies)).toEqual({ "docs/a": "Seed text.", "docs/b": "Published text." });
  });
});
