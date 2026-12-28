// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, test, vi } from "vitest"
import type { DocsContentNavigationSectionDto, DocsContentPageDto } from "@doxahq/contracts"

import { ContentPageTree } from "~/components/dashboard/content/content-page-tree"
import { buildContentTree } from "~/lib/dashboard/content-navigation"

afterEach(() => {
  cleanup()
  // The tree remembers its open rows in the browser.
  globalThis.localStorage?.clear()
})

const page = (href: string, title: string): DocsContentPageDto => ({
  href,
  title,
  status: "published",
  sourcePath: "",
  icon: null,
})
const pages = [page("/setup", "Setup"), page("/setup/mac", "Mac"), page("/aws", "AWS")]
const navigation: DocsContentNavigationSectionDto[] = [
  {
    slug: "default",
    label: "Docs",
    isDefault: true,
    groups: [
      { heading: "Guides", groupIndex: 0, hrefs: ["/setup", "/setup/mac"], pageDepths: { "/setup/mac": 1 } },
      { heading: "Cloud", groupIndex: 1, depth: 1, hrefs: ["/aws"], pageDepths: { "/aws": 1 } },
    ],
  },
]

function renderTree(selectedHref: string, onSelect = vi.fn()) {
  render(
    <ContentPageTree
      projectId="p1"
      tree={buildContentTree(pages, navigation)}
      selectedHref={selectedHref}
      home={{ href: null, pending: false }}
      onSelect={onSelect}
      disabled={false}
      openDialog={vi.fn()}
      onDelete={vi.fn()}
      pageAgents={{ isLocked: () => false }}
    />,
  )
  return onSelect
}

const childToggle = () => screen.getByRole("button", { name: "Pages under Setup" })

test("opens the parent page and the groups around the selected page", () => {
  renderTree("/setup/mac")
  expect(childToggle().getAttribute("aria-expanded")).toBe("true")
  expect(screen.getByTitle("/setup/mac").getAttribute("aria-current")).toBe("page")
  expect(screen.queryByTitle("/aws")).toBeNull()
})

test("a parent page opens its child pages without a page switch", () => {
  const onSelect = renderTree("/setup")
  expect(screen.queryByTitle("/setup/mac")).toBeNull()
  act(() => void fireEvent.click(childToggle()))
  expect(screen.getByTitle("/setup/mac")).toBeTruthy()
  expect(onSelect).not.toHaveBeenCalled()
  act(() => void fireEvent.click(screen.getByTitle("/setup")))
  expect(onSelect).toHaveBeenCalledWith("/setup")
})
