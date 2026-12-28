// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

import { SearchEngineVisibilitySection } from "~/components/dashboard/content/site-settings/search-engine-visibility-section"
import { SiteSettingsProvider } from "~/components/dashboard/content/site-settings/site-settings-context"

const apiFetch = vi.fn()
vi.mock("~/lib/platform-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/lib/platform-api")>()),
  apiFetch: (...args: unknown[]) => apiFetch(...args),
}))

function renderSection(readOnly = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <SiteSettingsProvider projectId="project-1" state={{} as never} readOnly={readOnly}>
        <SearchEngineVisibilitySection />
      </SiteSettingsProvider>
    </QueryClientProvider>,
  )
}

const NAME = "Hide acme.doxa.page from search engines"

describe("search engine visibility", () => {
  beforeEach(() => {
    apiFetch.mockReset()
    apiFetch.mockResolvedValueOnce({ hostname: "acme.doxa.page", hiddenFromSearchEngines: false })
  })
  afterEach(cleanup)

  test("names the hostname and saves the change", async () => {
    apiFetch.mockResolvedValueOnce({ hostname: "acme.doxa.page", hiddenFromSearchEngines: true })
    renderSection()
    const toggle = await screen.findByRole("switch", { name: NAME })
    expect(toggle.getAttribute("aria-checked")).toBe("false")

    await userEvent.click(toggle)
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"))
    expect(apiFetch).toHaveBeenLastCalledWith("/projects/project-1/search-visibility", {
      method: "PUT",
      json: { hiddenFromSearchEngines: true },
    })
  })

  test("goes back and shows the error when the save fails", async () => {
    apiFetch.mockRejectedValueOnce(new Error("The API is not available."))
    renderSection()
    const toggle = await screen.findByRole("switch", { name: NAME })

    await userEvent.click(toggle)
    expect(await screen.findByRole("alert")).toBeTruthy()
    expect(toggle.getAttribute("aria-checked")).toBe("false")
  })

  test("a viewer sees the setting and cannot change it", async () => {
    renderSection(true)
    expect((await screen.findByRole<HTMLButtonElement>("switch", { name: NAME })).disabled).toBe(true)
  })
})
