// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { DocsContentOverviewDto } from "@doxahq/contracts"
import { FREE_PLAN_ENTITLEMENTS, resolveSiteConfig, type DocsRedirect } from "@doxahq/site-config"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

import { SiteSettingsProvider } from "~/components/dashboard/content/site-settings/site-settings-context"
import { RedirectsTab } from "~/components/dashboard/content/site-settings/tabs/redirects-tab"
import { sectionFromPath } from "~/components/dashboard/site-settings/site-settings-layout"
import { describePointer, tabForPointer } from "~/lib/dashboard/site-settings-issues"
import { useSiteSettings } from "~/lib/dashboard/use-site-settings"

const applyProjectContentEdits = vi.fn(async (_projectId: string, _input: unknown) => null)

vi.mock("~/lib/platform-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/lib/platform-api")>()),
  applyProjectContentEdits: (projectId: string, input: unknown) => applyProjectContentEdits(projectId, input),
}))

function overview(redirects: DocsRedirect[]): DocsContentOverviewDto {
  return {
    projectId: "project-1",
    projectSlug: "acme",
    siteId: "site-1",
    publishedVersion: { id: "v1", versionNumber: 1, createdAt: "2026-09-24T00:00:00.000Z" },
    working: { branchId: null, baseVersionId: "v1", editedHrefs: [], changeCount: 0, revision: 0, createdAt: null, updatedAt: null, isBaseCurrent: true },
    entitlements: { ...FREE_PLAN_ENTITLEMENTS },
    siteConfig: {
      published: resolveSiteConfig({ name: "Acme", ...(redirects.length ? { redirects } : {}) }),
      working: null,
    },
    pages: [{ href: "/guide", title: "Guide", sourcePath: "source/guide/index.mdx", status: "published", icon: null }],
    navigation: [],
  }
}

function Harness({ content }: { content: DocsContentOverviewDto }) {
  const state = useSiteSettings({ projectId: "project-1", branch: "main", overview: content })
  return (
    <SiteSettingsProvider projectId="project-1" state={state}>
      <RedirectsTab />
      <button type="button" onClick={() => void state.saveNow()}>
        Save
      </button>
    </SiteSettingsProvider>
  )
}

function renderTab(redirects: DocsRedirect[] = []) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Harness content={overview(redirects)} />
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

const many = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ from: `/old-${index}`, to: "/guide" }))

const fromValues = () =>
  screen.queryAllByLabelText<HTMLInputElement>("From").map((input) => input.value)

const savedConfig = () => {
  const input = applyProjectContentEdits.mock.lastCall?.[1] as
    | { edits: { config: { redirects?: DocsRedirect[] } }[] }
    | undefined
  return input?.edits[0]?.config
}

describe("the Redirects page", () => {
  beforeEach(() => applyProjectContentEdits.mockClear())
  afterEach(cleanup)

  test("adds a redirect and saves it with the site settings", async () => {
    const user = renderTab()
    expect(screen.getByText("No redirects yet.")).toBeTruthy()
    await user.click(screen.getByRole("button", { name: "Add redirect" }))
    expect(document.activeElement).toBe(screen.getByLabelText("From"))
    await user.keyboard("/old")
    await user.type(screen.getByLabelText("To"), "/guide")
    await user.click(screen.getByRole("button", { name: "Save" }))
    await waitFor(() => expect(savedConfig()?.redirects).toEqual([{ from: "/old", to: "/guide" }]))
  })

  test("shows the shared validation message at the field, and does not save", async () => {
    const user = renderTab([{ from: "/old", to: "/guide" }])
    await user.click(screen.getByRole("button", { name: "Add redirect" }))
    const row = within(screen.getByRole("listitem", { name: "New redirect" }))
    await user.type(row.getByLabelText("From"), "/old")
    await user.type(row.getByLabelText("To"), "https://example.com")
    await user.tab()
    expect(screen.getByText(/^This path is not valid/)).toBeTruthy()

    await user.clear(screen.getAllByLabelText("To")[0])
    await user.type(screen.getAllByLabelText("To")[0], "/guide")
    await user.click(screen.getByRole("button", { name: "Save" }))
    expect(await screen.findByText(/^This path already has a redirect/)).toBeTruthy()
    expect(applyProjectContentEdits).not.toHaveBeenCalled()
  })

  test("removes the last redirect, and the setting with it", async () => {
    const user = renderTab([{ from: "/old", to: "/guide" }])
    await user.click(screen.getByRole("button", { name: "Remove redirect from /old" }))
    await user.click(screen.getByRole("button", { name: "Save" }))
    await waitFor(() => expect(applyProjectContentEdits).toHaveBeenCalled())
    expect(savedConfig()).not.toHaveProperty("redirects")
  })

  test("offers a search above ten redirects, and removes the right row in it", async () => {
    const user = renderTab(many(11))
    await user.type(screen.getByRole("searchbox", { name: "Search redirects" }), "OLD-1")
    expect(fromValues()).toEqual(["/old-10", "/old-1"])
    await user.click(screen.getByRole("button", { name: "Remove redirect from /old-1" }))
    expect(fromValues()).toEqual(["/old-10"])
    await user.click(screen.getByRole("button", { name: "Save" }))
    await waitFor(() => expect(savedConfig()?.redirects).toHaveLength(10))
    expect(savedConfig()?.redirects?.some(({ from }) => from === "/old-1")).toBe(false)
  })

  test("has no search for a short list", () => {
    renderTab(many(10))
    expect(screen.queryByRole("searchbox")).toBeNull()
  })

  test("shows a long list in steps, newest first", async () => {
    const user = renderTab(many(120))
    expect(fromValues()).toHaveLength(50)
    expect(fromValues()[0]).toBe("/old-119")
    await user.click(screen.getByRole("button", { name: "Show more" }))
    expect(fromValues()).toHaveLength(100)
  })
})

test("redirect issues lead to the Redirects page", () => {
  expect(sectionFromPath("/dashboard/projects/p1/site/redirects")).toBe("redirects")
  expect(tabForPointer("/redirects/3/from")).toBe("redirects")
  expect(describePointer("/redirects/3/from")).toBe("Redirects 4 · From")
})
