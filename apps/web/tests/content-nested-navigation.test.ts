import { describe, expect, test } from "vitest"
import type {
  DocsContentNavigationGroupDto,
  DocsContentNavigationSectionDto,
  DocsContentOverviewDto,
  DocsContentPageDto,
} from "@doxahq/contracts"

import { contentDeleteIncludesPage } from "~/lib/dashboard/content-delete"
import {
  applyOptimisticMove,
  destinationExpandIds,
  flattenContentTree,
  movesAcrossSections,
  planContentDrop,
  springOpenTarget,
  type ContentDragRow,
} from "~/lib/dashboard/content-drag"
import { buildContentTree, findPagePath } from "~/lib/dashboard/content-navigation"
import {
  contentGroupPages,
  contentPageBranch,
  pageAncestorExpandIds,
} from "~/lib/dashboard/content-tree-nodes"
import { followPageRename } from "~/lib/dashboard/page-slug"
import { overviewSiteSettings } from "./fixtures/site-settings"

const groups: DocsContentNavigationGroupDto[] = [
  { heading: null, groupIndex: null, hrefs: ["/"] },
  {
    heading: "Guides",
    groupIndex: 0,
    hrefs: ["/setup", "/setup/mac", "/setup/linux"],
    pageDepths: { "/setup/mac": 1, "/setup/linux": 1 },
  },
  {
    heading: "Cloud",
    groupIndex: 1,
    depth: 1,
    hrefs: ["/aws", "/aws/regions"],
    pageDepths: { "/aws": 1, "/aws/regions": 2 },
  },
  { heading: "Local", groupIndex: 2, depth: 1, hrefs: ["/docker"], pageDepths: { "/docker": 1 } },
  // The pages of "Guides" after its nested groups.
  { heading: "Guides", groupIndex: 0, hrefs: ["/faq"] },
  { heading: "Reference", groupIndex: 3, hrefs: ["/errors"] },
]
const navigation: DocsContentNavigationSectionDto[] = [
  { slug: "default", label: "Docs", isDefault: true, groups },
  {
    slug: "sdk",
    label: "SDK",
    isDefault: false,
    groups: [{ heading: "Clients", groupIndex: 0, hrefs: ["/sdk/node", "/sdk/go"] }],
  },
]
const overview: DocsContentOverviewDto = {
  projectId: "project-1",
  projectSlug: "docs",
  siteId: "site-1",
  publishedVersion: { id: "version-1", versionNumber: 1, createdAt: "2026-12-01T00:00:00.000Z" },
  working: {
    branchId: null,
    baseVersionId: "11111111-1111-4111-8111-111111111111",
    editedHrefs: [],
    changeCount: 0,
    revision: 0,
    createdAt: null,
    updatedAt: null,
    isBaseCurrent: true,
  },
  ...overviewSiteSettings(),
  pages: navigation.flatMap((section) => section.groups.flatMap((group) => group.hrefs.map(page))),
  navigation,
}
const tree = buildContentTree(overview.pages, navigation)
const rows = openRows(overview)

describe("nested content rows", () => {
  test("shows each group once, with its nested groups and child pages below it", () => {
    expect(outline(rows)).toEqual([
      "Docs",
      "  /",
      "  Guides",
      "    /setup",
      "      /setup/mac",
      "      /setup/linux",
      "    Cloud",
      "      /aws",
      "        /aws/regions",
      "    Local",
      "      /docker",
      "    /faq",
      "  Reference",
      "    /errors",
      "SDK",
      "  Clients",
      "    /sdk/node",
      "    /sdk/go",
    ])
  })

  test("hides the rows of a closed group and of a closed parent page", () => {
    const open = new Set(["default", "default:Guides#0"])
    expect(outline(flattenContentTree(tree, open).slice(0, 8))).toEqual([
      "Docs",
      "  /",
      "  Guides",
      "    /setup",
      "    Cloud",
      "    Local",
      "    /faq",
      "  Reference",
    ])
  })

  test("opens every row around the selected page", () => {
    expect(pageAncestorExpandIds(tree, "/aws/regions")).toEqual([
      "default",
      "default:Guides#0",
      "default:Cloud#0",
      "page:/aws",
    ])
    expect(pageAncestorExpandIds(tree, "/")).toEqual(["default"])
    expect(pageAncestorExpandIds(tree, "/missing")).toEqual([])
    expect(findPagePath(tree, "/faq")?.groupId).toBe("default:Guides#0")
  })

  test("counts the pages of nested groups and of parent pages", () => {
    expect(contentGroupPages(tree[0]!, 0).map((entry) => entry.href)).toEqual([
      "/setup",
      "/setup/mac",
      "/setup/linux",
      "/aws",
      "/aws/regions",
      "/docker",
      "/faq",
    ])
    expect(contentPageBranch(tree[0]!, "/aws")).toHaveLength(2)
  })
})

describe("drag and drop in a nested navigation", () => {
  const drops = rows.flatMap((active) =>
    rows.flatMap((over) =>
      (["before", "after"] as const).flatMap((placement) => {
        const plan = planContentDrop(rows, active.id, over.id, placement)
        return plan?.edit && plan.indicator && active.kind !== "section"
          ? [{ active, over, placement, edit: plan.edit, indicator: plan.indicator }]
          : []
      }),
    ),
  )

  test("every drop keeps every page and group, and lands where the line is", () => {
    expect(drops.length).toBeGreaterThan(200)
    for (const { active, over, placement, edit, indicator } of drops) {
      const name = `${active.id} ${placement} ${over.id}`
      const next = applyOptimisticMove(overview, edit)
      expect(next, name).not.toBeNull()
      const nextRows = openRows(next!)
      expect(contentLabels(nextRows), name).toEqual(contentLabels(rows))

      // Labels keep their value when a move to another section changes hrefs.
      const landed = nextRows.findIndex((row) => row.label === active.label)
      const moved = new Set(branchLabels(rows, active))
      const neighbor = rows.find((row) => row.id === indicator.rowId)!.label
      expect(nextRows[landed]!.depth, name).toBe(indicator.depth)
      if (indicator.edge === "top") {
        expect(nextRows[landed + moved.size]!.label, name).toBe(neighbor)
      } else if (!moved.has(neighbor)) {
        expect(nextRows[landed - 1]!.label, name).toBe(neighbor)
      }
    }
  })

  test("moves nothing below the dragged page itself", () => {
    expect(planContentDrop(rows, "page:/setup", "page:/setup/linux", "after")).toBeNull()
  })

  test("a drop on the place of the row stays", () => {
    expect(planContentDrop(rows, "page:/setup/linux", "page:/setup/mac", "after")?.edit).toBeNull()
    expect(planContentDrop(rows, "page:/setup", "group:default:Guides#0", "after")?.edit).toBeNull()
  })

  test("after the last child page, a page lands after the parent page", () => {
    expect(planContentDrop(rows, "page:/errors", "page:/aws/regions", "after")).toEqual({
      edit: {
        type: "move_page",
        href: "/errors",
        toSectionSlug: "default",
        toGroupIndex: 1,
        beforeHref: null,
      },
      indicator: { rowId: "page:/aws/regions", edge: "bottom", depth: 3 },
    })
  })

  test("rests open a closed parent page, and keeps the landing branches open", () => {
    const open = new Set(["default", "default:Guides#0"])
    const closed = flattenContentTree(tree, open)
    expect(springOpenTarget(closed, "page:/faq", "page:/setup", open)).toBe("page:/setup")
    expect(
      destinationExpandIds(rows, {
        type: "move_page",
        href: "/errors",
        toSectionSlug: "default",
        toGroupIndex: 1,
        beforeHref: "/aws/regions",
      }),
    ).toEqual(["default", "default:Guides#0", "default:Cloud#0", "page:/aws"])
  })

  test("predicts the depths of a moved branch", () => {
    const next = applyOptimisticMove(overview, {
      type: "move_page",
      href: "/setup",
      toSectionSlug: "sdk",
      toGroupIndex: 0,
      beforeHref: "/sdk/go",
    })
    expect(next?.navigation[1]?.groups).toEqual([
      {
        heading: "Clients",
        groupIndex: 0,
        hrefs: ["/sdk/node", "/sdk/setup", "/sdk/setup/mac", "/sdk/setup/linux", "/sdk/go"],
        pageDepths: { "/sdk/setup/mac": 1, "/sdk/setup/linux": 1 },
      },
    ])
  })
})

describe("the open page and nested changes", () => {
  test("a child page moves with its parent page", () => {
    const move = { type: "move_page", href: "/aws", toSectionSlug: "sdk", toGroupIndex: 0, beforeHref: null } as const
    expect(movesAcrossSections(move, "/aws/regions", navigation)).toBe(true)
    expect(movesAcrossSections(move, "/docker", navigation)).toBe(false)
  })

  test("a deleted group takes its nested groups, and a deleted page leaves its child pages", () => {
    const deleteGroup = { type: "delete_group", sectionSlug: "default", groupIndex: 0 } as const
    expect(contentDeleteIncludesPage(deleteGroup, "/docker", navigation)).toBe(true)
    expect(contentDeleteIncludesPage(deleteGroup, "/errors", navigation)).toBe(false)
    expect(contentDeleteIncludesPage({ type: "delete_page", href: "/aws" }, "/aws/regions", navigation)).toBe(false)
  })

  test("a renamed page keeps its depth", () => {
    const renamed = followPageRename(overview, "/aws/regions", "/aws/zones")
    expect(renamed.navigation[0]?.groups[2]?.pageDepths).toEqual({ "/aws": 1, "/aws/zones": 2 })
  })
})

function page(href: string): DocsContentPageDto {
  return { href, title: href, status: "published", sourcePath: "", icon: null }
}

function openRows({ pages, navigation: sections }: DocsContentOverviewDto): ContentDragRow[] {
  const nextTree = buildContentTree(pages, sections)
  let open = new Set<string>()
  // Each pass shows the rows below the rows of the last one.
  for (;;) {
    const visible = flattenContentTree(nextTree, open)
    const next = new Set(visible.flatMap((row) => (row.expandId ? [row.expandId] : [])))
    if (next.size === open.size) return visible
    open = next
  }
}

function branchLabels(all: readonly ContentDragRow[], row: ContentDragRow): string[] {
  const start = all.indexOf(row)
  const length = all.slice(start + 1).findIndex((candidate) => candidate.depth <= row.depth)
  return all.slice(start, length < 0 ? undefined : start + 1 + length).map((candidate) => candidate.label)
}

/** The groups and pages. A section that a move empties leaves the tree. */
function contentLabels(all: readonly ContentDragRow[]): string[] {
  return all.flatMap((row) => (row.kind === "section" ? [] : [row.label])).sort()
}

function outline(all: readonly ContentDragRow[]): string[] {
  return all.map((row) => `${"  ".repeat(row.depth)}${row.label}`)
}
