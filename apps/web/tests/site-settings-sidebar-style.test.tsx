// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { DocsContentOverviewDto } from "@doxahq/contracts"
import { FREE_PLAN_ENTITLEMENTS, resolveSiteConfig } from "@doxahq/site-config"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

import { SiteSettingsProvider } from "~/components/dashboard/content/site-settings/site-settings-context"
import { LayoutTab } from "~/components/dashboard/content/site-settings/tabs/layout-tab"
import { useSiteSettings } from "~/lib/dashboard/use-site-settings"

const applyProjectContentEdits = vi.fn(async (_projectId: string, _input: unknown) => null)

vi.mock("~/lib/platform-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/lib/platform-api")>()),
  applyProjectContentEdits: (projectId: string, input: unknown) => applyProjectContentEdits(projectId, input),
}))

type ConfigInput = Parameters<typeof resolveSiteConfig>[0]

function overview(config: ConfigInput): DocsContentOverviewDto {
  return {
    projectId: "project-1",
    projectSlug: "acme",
    siteId: "site-1",
    publishedVersion: { id: "v1", versionNumber: 1, createdAt: "2026-09-24T00:00:00.000Z" },
    working: { branchId: null, baseVersionId: "v1", editedHrefs: [], changeCount: 0, revision: 0, createdAt: null, updatedAt: null, isBaseCurrent: true },
    entitlements: { ...FREE_PLAN_ENTITLEMENTS },
    siteConfig: { published: resolveSiteConfig({ name: "Acme", ...config }), working: null },
    pages: [{ href: "/", title: "Home", sourcePath: "source/index.mdx", status: "published", icon: null }],
    navigation: [],
  }
}

function Harness({ content }: { content: DocsContentOverviewDto }) {
  const state = useSiteSettings({ projectId: "project-1", branch: "main", overview: content })
  return (
    <SiteSettingsProvider projectId="project-1" state={state}>
      <LayoutTab />
      <button type="button" onClick={() => void state.saveNow()}>
        Save
      </button>
    </SiteSettingsProvider>
  )
}

function renderTab(config: ConfigInput = {}) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Harness content={overview(config)} />
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

async function save(user: ReturnType<typeof userEvent.setup>) {
  applyProjectContentEdits.mockClear()
  await user.click(screen.getByRole("button", { name: "Save" }))
  await waitFor(() => expect(applyProjectContentEdits).toHaveBeenCalled())
  return applyProjectContentEdits.mock.lastCall?.[1]
}

const radioGroup = (name: string) => within(screen.getByRole("radiogroup", { name }))
const preview = () => within(screen.getByRole("group", { name: /^Sidebar preview/ }))

describe("the sidebar look settings", () => {
  beforeEach(() => applyProjectContentEdits.mockClear())
  afterEach(cleanup)

  test("start on bold group headings, subtle page links and lines between groups", () => {
    renderTab()
    const headings = radioGroup("Group headings")
    expect(headings.getByRole("radio", { name: /^Bold/ }).getAttribute("aria-checked")).toBe("true")
    expect(headings.getByRole("radio", { name: /^Bold/ }).textContent).toContain("Default")
    expect(headings.getByRole("radio", { name: /^Small/ }).getAttribute("aria-checked")).toBe("false")
    expect(radioGroup("Page links").getByRole("radio", { name: /^Subtle/ }).getAttribute("aria-checked")).toBe("true")
    expect(screen.getByRole("switch", { name: "Lines between groups" }).getAttribute("aria-checked")).toBe("true")
  })

  test("save the chosen heading and page styles in the layout", async () => {
    const user = renderTab()
    await user.click(radioGroup("Group headings").getByRole("radio", { name: /^Caps/ }))
    await user.click(radioGroup("Page links").getByRole("radio", { name: /^Compact/ }))
    expect(screen.getByText(/^Group headings are small capital letters/)).toBeTruthy()
    expect(screen.getByText(/^Page links are smaller and closer together/)).toBeTruthy()
    expect(await save(user)).toMatchObject({
      edits: [{ config: { layout: { groupHeadings: "caps", pageLinks: "compact", groupLines: true } } }],
    })
  })

  test("save the lines turned off, and remove the layout when every value is back at its default", async () => {
    const user = renderTab()
    const lines = screen.getByRole("switch", { name: "Lines between groups" })
    await user.click(lines)
    expect(await save(user)).toMatchObject({ edits: [{ config: { layout: { groupLines: false } } }] })

    await user.click(lines)
    const input = await save(user)
    expect(input).toMatchObject({ edits: [{ config: { name: "Acme" } }] })
    expect(input).not.toMatchObject({ edits: [{ config: { layout: expect.anything() } }] })
  })

  test("move the choice with the arrow keys, and keep only the chosen card in the Tab order", async () => {
    const user = renderTab()
    const bold = radioGroup("Group headings").getByRole("radio", { name: /^Bold/ })
    expect(bold.tabIndex).toBe(0)
    expect(radioGroup("Group headings").getByRole("radio", { name: /^Small/ }).tabIndex).toBe(-1)
    bold.focus()
    await user.keyboard("{ArrowRight}")
    const small = radioGroup("Group headings").getByRole("radio", { name: /^Small/ })
    expect(small.getAttribute("aria-checked")).toBe("true")
    expect(document.activeElement).toBe(small)
  })

  test("show a site that kept the old look with its own choices", () => {
    renderTab({ layout: { groupHeadings: "small", pageLinks: "bright", groupLines: false } })
    expect(radioGroup("Group headings").getByRole("radio", { name: /^Small/ }).getAttribute("aria-checked")).toBe("true")
    expect(radioGroup("Page links").getByRole("radio", { name: /^Bright/ }).getAttribute("aria-checked")).toBe("true")
    expect(screen.getByRole("switch", { name: "Lines between groups" }).getAttribute("aria-checked")).toBe("false")
  })
})

describe("the sidebar preview", () => {
  afterEach(cleanup)

  test("draws fixed headings until the groups become collapsible", async () => {
    const user = renderTab()
    expect(preview().queryByRole("button", { name: "Getting started" })).toBeNull()

    await user.click(screen.getByRole("switch", { name: "Collapsible groups" }))
    const heading = preview().getByRole("button", { name: "Getting started" })
    expect(heading.getAttribute("aria-expanded")).toBe("true")

    await user.click(heading)
    expect(heading.getAttribute("aria-expanded")).toBe("false")
    const pages = document.getElementById(heading.getAttribute("aria-controls") ?? "")
    expect(pages?.hasAttribute("inert")).toBe(true)
  })

  test("keeps a hidden copy of the open menu, so a closed group does not change its height", async () => {
    const user = renderTab({ layout: { collapsibleGroups: true } })
    await user.click(preview().getByRole("button", { name: "Getting started" }))
    const sizer = screen.getByRole("group", { name: /^Sidebar preview/ }).querySelector('[aria-hidden="true"]')
    expect(sizer?.hasAttribute("inert")).toBe(true)
    expect(sizer?.querySelector("button")).toBeNull()
    for (const page of ["Introduction", "Quickstart", "Installation", "Configuration"]) {
      expect(sizer?.textContent).toContain(page)
    }
  })

  test("opens every group again when the groups stop and start being collapsible", async () => {
    const user = renderTab({ layout: { collapsibleGroups: true } })
    await user.click(preview().getByRole("button", { name: "Guides" }))
    const collapsible = screen.getByRole("switch", { name: "Collapsible groups" })
    await user.click(collapsible)
    await user.click(collapsible)
    expect(preview().getByRole("button", { name: "Guides" }).getAttribute("aria-expanded")).toBe("true")
  })

  test("switches between the dark and the light mode of the site", async () => {
    const user = renderTab()
    expect(screen.getByRole("group", { name: "Sidebar preview, dark mode" })).toBeTruthy()
    await user.click(radioGroup("Preview mode").getByRole("radio", { name: "Light" }))
    expect(screen.getByRole("group", { name: "Sidebar preview, light mode" })).toBeTruthy()
  })

  test("has no light mode for a dark-only theme", () => {
    renderTab({ theme: { colorMode: "dark-only" } })
    expect(screen.getByText("This theme is dark only.")).toBeTruthy()
    expect(screen.queryByRole("radiogroup", { name: "Preview mode" })).toBeNull()
  })

  test("marks the open page of the sample menu, without links that go nowhere", () => {
    renderTab()
    const menu = preview()
    expect(menu.queryAllByRole("link")).toEqual([])
    const open = menu.getAllByText("Quickstart").find((element) => element.closest("[aria-hidden]") === null)
    expect(open?.parentElement?.className).toContain("text-primary")
  })
})
