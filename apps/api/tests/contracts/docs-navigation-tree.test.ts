import { describe, expect, test } from "vitest";
import { docsContentNavigationGroupSchema } from "@doxahq/contracts";
import {
  groupsFromNavigationEntries,
  navigationEntriesFromGroups,
  type DocsNavigationEntry,
} from "@doxahq/contracts/docs-navigation-groups";
import {
  buildNavTree,
  cutNavBranch,
  insertNavBranch,
  navGroupEnd,
  navGroups,
  normalizeNavDepths,
  removeNavPage,
  type NavTreeItem,
  type NavTreeNode,
} from "@doxahq/contracts/docs-navigation-tree";

const heading = (text: string, depth?: number): NavTreeNode => ({
  heading: text,
  ...(depth ? { depth } : {}),
});
const page = (href: string, depth?: number): NavTreeNode => ({
  href,
  ...(depth ? { depth } : {}),
});
const spacer: NavTreeNode = { spacer: true };

/** `Guides > /a > /a/b`, a nested group, then a page of the outer group again. */
const nested: NavTreeNode[] = [
  page("/start"),
  heading("Guides"),
  page("/a"),
  page("/a/b", 1),
  heading("Deep", 1),
  page("/deep", 1),
  page("/deep/er", 2),
  page("/after"),
  spacer,
  heading("Reference"),
  page("/ref"),
];

function outline(items: NavTreeItem<NavTreeNode>[]): unknown[] {
  return items.map(({ node, children }) => {
    const name = node.heading ?? node.href ?? "---";
    return children.length > 0 ? [name, outline(children)] : name;
  });
}

describe("docs navigation nesting", () => {
  test("reads groups, nested groups and child pages from the flat list", () => {
    expect(outline(buildNavTree(nested))).toEqual([
      "/start",
      [
        "Guides",
        [["/a", ["/a/b"]], ["Deep", [["/deep", ["/deep/er"]]]], "/after"],
      ],
      "---",
      ["Reference", ["/ref"]],
    ]);
  });

  test("gives each page its nearest group", () => {
    const groupOf = navGroups(nested).map((index) =>
      index === null ? null : nested[index]!.heading,
    );
    expect(groupOf[0]).toBeNull();
    expect(groupOf[3]).toBe("Guides");
    expect(groupOf[6]).toBe("Deep");
    expect(groupOf[7]).toBe("Guides");
    expect(groupOf[10]).toBe("Reference");
  });

  test("closes gaps in the nesting and keeps siblings together", () => {
    expect(
      normalizeNavDepths([heading("A"), page("/a", 3), page("/b", 3), page("/c", 4)]),
    ).toEqual([heading("A"), page("/a"), page("/b"), page("/c", 1)]);
    expect(normalizeNavDepths(nested)).toEqual(nested);
  });

  test("lifts the child pages of a removed page", () => {
    const nodes = [heading("A"), page("/x"), page("/a"), page("/a/b", 1), page("/a/b/c", 2)];
    expect(removeNavPage(nodes, 2)).toEqual([
      heading("A"),
      page("/x"),
      page("/a/b"),
      page("/a/b/c", 1),
    ]);
  });

  test("moves a branch to another level, and refuses one that gets too deep", () => {
    const { rest, branch } = cutNavBranch(nested, 2);
    const target = navGroupEnd(rest, 2);
    expect(insertNavBranch(rest, branch, target)?.slice(1, 7)).toEqual([
      heading("Guides"),
      heading("Deep", 1),
      page("/deep", 1),
      page("/deep/er", 2),
      page("/a", 1),
      page("/a/b", 2),
    ]);
    expect(insertNavBranch(rest, branch, { index: 5, level: 5 })).toBeNull();
  });
});

describe("docs navigation groups", () => {
  const entries: DocsNavigationEntry[] = [
    { href: "/start" },
    { heading: "Guides", groupIndex: 0 },
    { href: "/a" },
    { href: "/a/b", depth: 1 },
    { heading: "Deep", groupIndex: 1, depth: 1 },
    { href: "/deep", depth: 1 },
    { href: "/after" },
    { heading: "Empty", groupIndex: 2 },
  ];

  test("splits a group around a nested one, and reads it back", () => {
    const groups = groupsFromNavigationEntries(entries);

    expect(groups).toEqual([
      { heading: null, groupIndex: null, hrefs: ["/start"] },
      { heading: "Guides", groupIndex: 0, hrefs: ["/a", "/a/b"], pageDepths: { "/a/b": 1 } },
      { heading: "Deep", groupIndex: 1, hrefs: ["/deep"], depth: 1, pageDepths: { "/deep": 1 } },
      { heading: "Guides", groupIndex: 0, hrefs: ["/after"] },
      { heading: "Empty", groupIndex: 2, hrefs: [] },
    ]);
    for (const group of groups) {
      expect(docsContentNavigationGroupSchema.parse(group)).toEqual(group);
    }
    expect(navigationEntriesFromGroups(groups)).toEqual(entries);
  });
});
