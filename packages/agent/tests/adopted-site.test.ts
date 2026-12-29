import { describe, expect, test } from "vitest";

import { applyAdoptedStructure } from "../src/doxa-agent/adopted-site";
import { prompts } from "../src/doxa-agent/prompts";
import type { DocPage, DocumentationStructure } from "../src/types";
import { analysisFixture } from "./fixtures";

const page = (id: string, extra: Partial<DocPage> = {}): DocPage => ({ id, title: id, description: id, ...extra });

/** The imported site: a quickstart at an old route of its own, and a guide. */
const IMPORTED: DocumentationStructure = {
  sections: [
    { id: "docs", title: "Docs", default: true, pages: [page("quickstart", { canonicalRoute: "/get-started" }), page("guide")] },
  ],
};

describe("applyAdoptedStructure", () => {
  test("keeps the old route of an imported page that the plan moved to another section", () => {
    const planned: DocumentationStructure = {
      sections: [
        { id: "docs", title: "Docs", default: true, pages: [page("guide")] },
        { id: "start", title: "Start", pages: [page("quickstart"), page("cli")] },
      ],
    };
    const adopted = applyAdoptedStructure(planned, IMPORTED, "fill");
    const routes = Object.fromEntries(adopted.sections.flatMap((section) => section.pages.map((entry) => [entry.id, entry.canonicalRoute])));
    expect(routes).toMatchObject({ quickstart: "/get-started", guide: "/guide" });
    expect(adopted.sections[1]!.pages.map((entry) => entry.id)).toEqual(["quickstart", "cli"]);
  });

  test("with the fix scope, drops the pages that the plan added, and a section that held only them", () => {
    const planned: DocumentationStructure = {
      sections: [
        { id: "docs", title: "Docs", default: true, pages: [page("quickstart"), page("cli"), page("guide")] },
        { id: "reference", title: "Reference", pages: [page("api")] },
      ],
    };
    const adopted = applyAdoptedStructure(planned, IMPORTED, "fix");
    expect(adopted.sections.map((section) => section.pages.map((entry) => entry.id))).toEqual([["quickstart", "guide"]]);
  });

  test("moves a new page off the route of an imported page", () => {
    const planned: DocumentationStructure = {
      sections: [{ id: "docs", title: "Docs", default: true, pages: [page("quickstart"), page("get-started")] }],
    };
    const adopted = applyAdoptedStructure(planned, IMPORTED, "refresh");
    expect(adopted.sections[0]!.pages.map((entry) => entry.canonicalRoute)).toEqual(["/get-started", "/get-started-2"]);
  });
});

describe("the writer prompt of an adopted site", () => {
  const imported = page("guide");
  const build = (adoptScope: "fix" | "fill" | "refresh") =>
    prompts.buildWriterPrompt({
      analysis: analysisFixture,
      sectionTitle: "Docs",
      page: imported,
      seedPageText: "Run `acme start` on port 3000.",
      adoptScope,
    }).user;

  test.each(["fix", "fill"] as const)("keeps the imported page word for word with the %s scope, and asks for a list of changes", (scope) => {
    const prompt = build(scope);
    expect(prompt).toContain("IMPORTED PAGE TO KEEP UP TO DATE");
    expect(prompt).toContain("<imported-page>\nRun `acme start` on port 3000.\n</imported-page>");
    expect(prompt).toContain("doxa-seed-conflicts");
    expect(prompt).not.toContain("EXISTING PAGE FROM THE SITE OWNER");
  });

  test("lets the fill scope add what the page leaves out, and keeps the fix scope from adding", () => {
    expect(build("fill")).toContain("Add a short section, an option, or a parameter");
    expect(build("fix")).toContain("Add no section");
  });

  test("writes a refresh like a seeded first run", () => {
    const prompt = build("refresh");
    expect(prompt).toContain("EXISTING PAGE FROM THE SITE OWNER");
    expect(prompt).not.toContain("IMPORTED PAGE TO KEEP UP TO DATE");
  });

  test("edits a published page of a later run with the adopt rules, and names its changed files", () => {
    const prompt = prompts.buildWriterPrompt({
      analysis: analysisFixture,
      sectionTitle: "Docs",
      page: imported,
      previousPage: { content: "---\ntitle: Guide\n---\n\nRun the CLI.", changedSources: ["src/cli.ts"] },
      adoptScope: "fix",
    }).user;
    expect(prompt).toContain("<imported-page>\nRun the CLI.\n</imported-page>");
    expect(prompt).toContain("Changed files this page depends on: src/cli.ts");
    expect(prompt).not.toContain("PUBLISHED VERSION OF THIS PAGE");
  });
});
