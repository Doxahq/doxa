import {
  DEFAULT_LAYOUT,
  docsLayout,
  resolveSiteConfig,
  sidebarPosition,
  sidebarStyle,
  toEditableSiteConfig,
} from "@doxahq/site-config"
import { describe, expect, test } from "vitest"

import { withLayout } from "~/lib/dashboard/site-settings-edits"
import { describePointer, tabForIssue, tabForPointer } from "~/lib/dashboard/site-settings-issues"

describe("sidebar position setting", () => {
  const config = toEditableSiteConfig(resolveSiteConfig({ name: "Docs" }))

  test("page edge is stored, and the default leaves no layout behind", () => {
    const edge = withLayout(config, { sidebar: "page-edge" })
    expect(edge.layout).toEqual({ ...DEFAULT_LAYOUT, sidebar: "page-edge" })
    expect(sidebarPosition(edge)).toBe("page-edge")

    const back = withLayout(edge, { sidebar: "beside-content" })
    expect("layout" in back).toBe(false)
    expect(back).toEqual(config)
  })

  test("collapsible groups keep the other layout value, and turning both back removes the layout", () => {
    const both = withLayout(withLayout(config, { sidebar: "page-edge" }), { collapsibleGroups: true })
    expect(docsLayout(both)).toMatchObject({ sidebar: "page-edge", collapsibleGroups: true })

    const groupsOnly = withLayout(both, { sidebar: "beside-content" })
    expect(groupsOnly.layout).toEqual({ ...DEFAULT_LAYOUT, collapsibleGroups: true })
    expect("layout" in withLayout(groupsOnly, { collapsibleGroups: false })).toBe(false)
  })

  test("its issues open the Appearance page, where the theme is", () => {
    expect(tabForPointer("/layout/sidebar")).toBe("theme")
    expect(tabForIssue({ path: "/layout/sidebar", code: "invalid_type" })).toBe("theme")
    expect(tabForIssue({ path: "/layout/width", code: "unknown_key" })).toBe("json")
  })
})

describe("sidebar look settings", () => {
  const config = toEditableSiteConfig(resolveSiteConfig({ name: "Docs" }))

  test("a chosen look is stored with the other layout values at their defaults", () => {
    const look = withLayout(config, { groupHeadings: "caps", pageLinks: "compact" })
    expect(look.layout).toEqual({ ...DEFAULT_LAYOUT, groupHeadings: "caps", pageLinks: "compact" })
    expect(sidebarStyle(look)).toEqual({ groupHeadings: "caps", pageLinks: "compact", groupLines: true })
  })

  test("the old look keeps every choice, and the default look leaves no layout behind", () => {
    const old = withLayout(config, { groupHeadings: "small", pageLinks: "bright", groupLines: false })
    expect(sidebarStyle(old)).toEqual({ groupHeadings: "small", pageLinks: "bright", groupLines: false })

    const back = withLayout(old, { groupHeadings: "bold", pageLinks: "subtle", groupLines: true })
    expect("layout" in back).toBe(false)
    expect(back).toEqual(config)
  })

  test("a change keeps the values that it does not name", () => {
    const edge = withLayout(config, { sidebar: "page-edge", groupLines: false })
    expect(withLayout(edge, { pageLinks: "bright" }).layout).toEqual({
      ...DEFAULT_LAYOUT,
      sidebar: "page-edge",
      groupLines: false,
      pageLinks: "bright",
    })
  })

  test.each([
    ["/layout/groupHeadings", "Layout · Group headings"],
    ["/layout/pageLinks", "Layout · Page links"],
    ["/layout/groupLines", "Layout · Lines between groups"],
    ["/layout/collapsibleGroups", "Layout · Collapsible groups"],
  ])("the issues of %s show as %s on the Appearance page", (pointer, label) => {
    expect(describePointer(pointer)).toBe(label)
    expect(tabForPointer(pointer)).toBe("theme")
  })
})
