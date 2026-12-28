import type { DocsContentEdit } from "@doxahq/contracts";
import { describe, expect, test } from "vitest";

import { buildPublishedNavigation } from "../../src/services/docs-content/navigation";
import {
  applyStructureEdit,
  restoreStructurePage,
  type ContentStructure,
} from "../../src/services/docs-content/structure";

type StructureEdit = Parameters<typeof applyStructureEdit>[1];

/**
 * The navigation as an outline, one line for each node: `#` marks a group,
 * and two spaces stand for one level of depth.
 */
const NESTED = [
  "Welcome",
  "# Guides",
  "Setup",
  "  Mac",
  "  Linux",
  "  # Cloud",
  "  AWS",
  "    Regions",
  "  # Local",
  "  Docker",
  "FAQ",
  "# Reference",
  "Errors",
];

describe("structure edits on nested navigation", () => {
  test("creates a page at the end of a nested group", () => {
    expect(
      edited({ type: "create_page", sectionSlug: "default", groupIndex: 1, title: "GCP", slug: "gcp" }),
    ).toEqual(replaceLines(NESTED, "    Regions", ["    Regions", "  GCP"]));
  });

  test("creates a page of an outer group after its nested groups", () => {
    expect(
      edited({ type: "create_page", sectionSlug: "default", groupIndex: 0, title: "Tips", slug: "tips" }),
    ).toEqual(replaceLines(NESTED, "FAQ", ["FAQ", "Tips"]));
  });

  test("moves a page with its child pages to the level of the target group", () => {
    expect(move("/setup", { group: 3 })).toEqual([
      "Welcome",
      "# Guides",
      "  # Cloud",
      "  AWS",
      "    Regions",
      "  # Local",
      "  Docker",
      "FAQ",
      "# Reference",
      "Errors",
      "Setup",
      "  Mac",
      "  Linux",
    ]);
    expect(move("/errors", { group: 1 })).toEqual([
      ...NESTED.slice(0, 8),
      "  Errors",
      ...NESTED.slice(8, 12),
    ]);
  });

  test("gives a page that moves before another page the level of that page", () => {
    expect(move("/errors", { group: 1, before: "/regions" })).toEqual([
      ...NESTED.slice(0, 7),
      "    Errors",
      ...NESTED.slice(7, 12),
    ]);
  });

  test("refuses a move below the page itself", () => {
    expect(() => move("/setup", { group: 0, before: "/mac" })).toThrowError(
      "A page cannot move below itself.",
    );
  });

  test("moves a group with its nested groups", () => {
    expect(
      edited({
        type: "move_group",
        sectionSlug: "default",
        groupIndex: 3,
        toSectionSlug: "default",
        beforeGroupIndex: 0,
      }),
    ).toEqual(["Welcome", "# Reference", "Errors", ...NESTED.slice(1, 11)]);
  });

  test("moves a nested group to the top level, and back to a nested level", () => {
    const lifted = edited({
      type: "move_group",
      sectionSlug: "default",
      groupIndex: 1,
      toSectionSlug: "default",
      beforeGroupIndex: null,
    });
    expect(lifted).toEqual([
      ...NESTED.slice(0, 5),
      ...NESTED.slice(8),
      "# Cloud",
      "AWS",
      "  Regions",
    ]);
    expect(
      edited(
        {
          type: "move_group",
          sectionSlug: "default",
          groupIndex: 3,
          toSectionSlug: "default",
          beforeGroupIndex: 1,
        },
        lifted,
      ),
    ).toEqual(NESTED);
  });

  test("refuses to move a group into itself or below five levels", () => {
    expect(() =>
      edited({
        type: "move_group",
        sectionSlug: "default",
        groupIndex: 0,
        toSectionSlug: "default",
        beforeGroupIndex: 1,
      }),
    ).toThrowError("The target group moved with the source group.");

    const deep = ["# A", "One", "  Two", "    Three", "      Four", "        Five", "          Six", "# B", "Top", "  Child"];
    expect(() => move("/top", { group: 0, before: "/six" }, deep)).toThrowError(
      "Pages and groups can be nested 5 levels deep at most.",
    );
  });

  test("keeps the child pages of a deleted page, one level up", () => {
    expect(edited({ type: "delete_page", href: "/setup" })).toEqual([
      "Welcome",
      "# Guides",
      "Mac",
      "Linux",
      ...NESTED.slice(5),
    ]);
  });

  test("deletes a group with everything it holds", () => {
    const result = applyStructureEdit(structureOf(NESTED), {
      type: "delete_group",
      sectionSlug: "default",
      groupIndex: 0,
    });
    expect(outline(result.structure)).toEqual(["Welcome", "# Reference", "Errors"]);
    expect(result.structure.pages.map((page) => page.href)).toEqual(["/welcome", "/errors"]);
    expect(result.bodyWrites).toHaveLength(7);
  });

  test("drops every group that a delete leaves empty", () => {
    const lines = ["Welcome", "# Outer", "  # Inner", "  Only", "# Last", "End"];
    expect(edited({ type: "delete_page", href: "/only" }, lines)).toEqual(["Welcome", "# Last", "End"]);
  });

  test("keeps the depth of a renamed page and group", () => {
    expect(
      edited({ type: "rename_page", href: "/aws", title: "Amazon", slug: "amazon" }),
    ).toEqual(replaceLines(NESTED, "  AWS", ["  Amazon"]));
    expect(
      edited({ type: "rename_group", sectionSlug: "default", groupIndex: 1, heading: "Hosted" }),
    ).toEqual(replaceLines(NESTED, "  # Cloud", ["  # Hosted"]));
  });

  test("restores nested pages where they were, in any order", () => {
    const source = structureOf(NESTED);
    const kept = structureOf(["Welcome", "# Reference", "Errors"]);
    const hrefs = source.pages.map((page) => page.href);
    for (const order of [hrefs, [...hrefs].reverse()]) {
      const restored = order.reduce(
        (structure, href) => restoreStructurePage(structure, source, href),
        kept,
      );
      expect(outline(restored)).toEqual(NESTED);
    }
  });
});

describe("page addresses that differ only by letter case", () => {
  const lines = ["Welcome", "Setup"];

  test("refuses a second page and allows a new case for the same page", () => {
    expect(() =>
      edited({ type: "create_page", sectionSlug: "default", groupIndex: null, title: "Setup", slug: "SetUp" }, lines),
    ).toThrowError("The page at /setup differs from /SetUp only by letter case.");

    const renamed = applyStructureEdit(structureOf(lines), {
      type: "rename_page",
      href: "/setup",
      title: "Setup",
      slug: "API/v1.2/my_page",
    });
    expect(renamed.structure.pages[1]).toMatchObject({
      href: "/API/v1.2/my_page",
      sourcePath: "source/API/v1.2/my_page/index.mdx",
    });
    expect(
      applyStructureEdit(structureOf(lines), {
        type: "rename_page",
        href: "/setup",
        title: "Setup",
        slug: "Setup",
      }).structure.pages[1]?.href,
    ).toBe("/Setup");
  });
});

describe("buildPublishedNavigation", () => {
  test("gives nested groups and child pages their depth, and leaves flat groups as they are", () => {
    const structure = structureOf(NESTED);
    const navigation = buildPublishedNavigation(
      {
        sectionsArtifact: [{ slug: "default", label: "Docs", default: true }],
        documentsBySection: new Map([["default", structure.sections[0]!.nodes]]),
      } as Parameters<typeof buildPublishedNavigation>[0],
      new Set(structure.pages.map((page) => page.href).filter((href) => href !== "/aws")),
    );
    expect(navigation.sections[0]?.groups).toEqual([
      { heading: null, groupIndex: null, hrefs: ["/welcome"] },
      {
        heading: "Guides",
        groupIndex: 0,
        hrefs: ["/setup", "/mac", "/linux"],
        pageDepths: { "/mac": 1, "/linux": 1 },
      },
      // The page over `/regions` is not in the manifest, so it moves up.
      { heading: "Cloud", groupIndex: 1, depth: 1, hrefs: ["/regions"], pageDepths: { "/regions": 1 } },
      { heading: "Local", groupIndex: 2, depth: 1, hrefs: ["/docker"], pageDepths: { "/docker": 1 } },
      { heading: "Guides", groupIndex: 0, hrefs: ["/faq"] },
      { heading: "Reference", groupIndex: 3, hrefs: ["/errors"] },
    ]);
  });
});

function edited(edit: DocsContentEdit, lines: readonly string[] = NESTED): string[] {
  return outline(applyStructureEdit(structureOf(lines), edit as StructureEdit).structure);
}

function move(
  href: string,
  target: { group: number | null; before?: string },
  lines: readonly string[] = NESTED,
): string[] {
  return edited(
    {
      type: "move_page",
      href,
      toSectionSlug: "default",
      toGroupIndex: target.group,
      beforeHref: target.before ?? null,
    },
    lines,
  );
}

function replaceLines(lines: readonly string[], line: string, next: string[]): string[] {
  return lines.flatMap((candidate) => (candidate === line ? next : [candidate]));
}

function structureOf(lines: readonly string[]): ContentStructure {
  const nodes = lines.map((line) => {
    const text = line.trim();
    const depth = (line.length - line.trimStart().length) / 2;
    const node: { heading?: string; title?: string; href?: string } = text.startsWith("# ")
      ? { heading: text.slice(2) }
      : { title: text, href: `/${text.toLowerCase()}` };
    return depth > 0 ? { ...node, depth } : node;
  });
  return {
    pages: nodes.flatMap(({ title, href }) =>
      title && href ? [{ title, href, sourcePath: `source${href}/index.mdx` }] : [],
    ),
    sections: [{ slug: "default", label: "Docs", default: true, attributes: {}, nodes }],
  };
}

function outline(structure: ContentStructure): string[] {
  return structure.sections.flatMap((section) =>
    (section.nodes as { heading?: string; title?: string; depth?: number }[]).map(
      (node) => `${"  ".repeat(node.depth ?? 0)}${node.heading ? `# ${node.heading}` : node.title}`,
    ),
  );
}
