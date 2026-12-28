// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

const api = vi.hoisted(() => ({ getImportPreview: vi.fn(), claimImportPreview: vi.fn(), startImportPreview: vi.fn() }))
vi.mock("~/lib/docs-import-api", () => api)

import { ImportPreviewPage } from "~/components/docs-import/import-preview-page"
import { sanitizeRedirectPath } from "~/lib/auth/safe-redirect"
import { ApiRequestError } from "~/lib/api-errors"
import { claimNextStep, importPreviewPath, keepSiteSignUpUrl } from "~/lib/docs-import/claim"
import { clearPendingImport, readPendingImport, writePendingImport } from "~/lib/docs-import/pending-import"

import { comparison, docsImport, importReport, reportList, siteImport } from "./fixtures/docs-import"
import { renderInRouter } from "./fixtures/render-in-router"
import { stubMemoryLocalStorage } from "./support/memory-storage"

const TOKEN = "secret-token"
const PREVIEW = docsImport({
  kind: "preview",
  projectId: null,
  urlCheck: null,
  report: importReport({ brokenLinks: reportList(1) }),
  expiresAt: new Date(Date.now() + 23.5 * 3_600_000).toISOString(),
})

beforeEach(() => {
  stubMemoryLocalStorage()
  vi.resetAllMocks()
  api.getImportPreview.mockResolvedValue(PREVIEW)
  api.claimImportPreview.mockResolvedValue(docsImport({ projectId: "p9" }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function renderPreview(isSignedIn: boolean) {
  return renderInRouter(<ImportPreviewPage token={TOKEN} isSignedIn={isSignedIn} />, { path: importPreviewPath(TOKEN) })
}

describe("the pending import", () => {
  test("lasts one hour, and the last one wins", () => {
    writePendingImport({ kind: "new", link: "acme/docs", name: "" }, 0)
    expect(readPendingImport(59 * 60_000)).toEqual({ kind: "new", link: "acme/docs", name: "" })
    expect(readPendingImport(61 * 60_000)).toBeNull()
    writePendingImport({ kind: "claim", token: TOKEN })
    expect(readPendingImport()).toEqual({ kind: "claim", token: TOKEN })
    clearPendingImport()
    expect(readPendingImport()).toBeNull()
  })

  test("ignores a value that this page did not write", () => {
    localStorage.setItem("doxa:pending-import", '{"savedAt":0,"pending":{"kind":"other"}}')
    expect(readPendingImport(1)).toBeNull()
    localStorage.setItem("doxa:pending-import", "{")
    expect(readPendingImport(1)).toBeNull()
  })
})

describe("the claim", () => {
  test("sign-up returns to the preview", () => {
    const redirect = new URL(keepSiteSignUpUrl(TOKEN), "https://doxa.so").searchParams.get("redirect")
    expect(redirect).toBe(`/import/${TOKEN}`)
    expect(sanitizeRedirectPath(redirect)).toBe(`/import/${TOKEN}`)
  })

  test("a refused claim says what it needs", () => {
    expect(claimNextStep(new ApiRequestError("x", 401, null))).toBe("sign_in")
    expect(claimNextStep(new ApiRequestError("x", 409, "repository_app_required"))).toBe("install_app")
    expect(claimNextStep(new ApiRequestError("x", 403, "project_limit_reached"))).toBe("show_error")
    expect(claimNextStep(new Error("x"))).toBe("show_error")
  })

  test("a signed-in visitor keeps the site with one click", async () => {
    const { router } = renderPreview(true)
    await userEvent.click(await screen.findByRole("button", { name: "Keep this site" }))
    await waitFor(() => expect(router.state.location.pathname).toBe("/dashboard/projects/p9/import"))
    expect(api.claimImportPreview).toHaveBeenCalledTimes(1)
  })

  test("opening a link never claims a site by itself", async () => {
    writePendingImport({ kind: "claim", token: "another-token" })
    renderPreview(true)
    await screen.findByRole("button", { name: "Keep this site" })
    expect(api.claimImportPreview).not.toHaveBeenCalled()
  })

  test("goes on after the sign-up or the app install, once", async () => {
    writePendingImport({ kind: "claim", token: TOKEN })
    const { router } = renderPreview(true)
    await waitFor(() => expect(router.state.location.pathname).toBe("/dashboard/projects/p9/import"))
    expect(api.claimImportPreview).toHaveBeenCalledTimes(1)
    expect(api.claimImportPreview).toHaveBeenCalledWith(TOKEN, {})
    expect(readPendingImport()).toBeNull()
  })

  test("without the GitHub App, offers the install and remembers the site", async () => {
    api.claimImportPreview.mockRejectedValue(new ApiRequestError("x", 409, "repository_app_required"))
    renderPreview(true)
    await userEvent.click(await screen.findByRole("button", { name: "Keep this site" }))
    const install = await screen.findByRole("link", { name: "Install the GitHub App" })
    install.addEventListener("click", (event) => event.preventDefault())
    await userEvent.click(install)
    expect(readPendingImport()).toEqual({ kind: "claim", token: TOKEN })
  })
})

describe("keeping a site that Doxa read from its address", () => {
  const SITE_PREVIEW = siteImport({
    kind: "preview",
    projectId: null,
    urlCheck: null,
    expiresAt: new Date(Date.now() + 23.5 * 3_600_000).toISOString(),
  })
  const box = () => screen.getByRole("checkbox", { name: "I own these docs, or I have the right to copy them." })

  beforeEach(() => api.getImportPreview.mockResolvedValue(SITE_PREVIEW))

  test("needs the ownership box, then sends it", async () => {
    const { router } = renderPreview(true)
    expect(await screen.findByText("The GitBook docs at docs.acme.com, as a Doxa site.")).toBeTruthy()
    await userEvent.click(screen.getByRole("button", { name: "Keep this site" }))
    expect(screen.getByRole("alert").textContent).toBe("Tick this box to confirm that you may copy these docs.")
    expect(document.activeElement).toBe(box())
    expect(api.claimImportPreview).not.toHaveBeenCalled()
    await userEvent.click(box())
    await userEvent.click(screen.getByRole("button", { name: "Keep this site" }))
    await waitFor(() => expect(router.state.location.pathname).toBe("/dashboard/projects/p9/import"))
    expect(api.claimImportPreview).toHaveBeenCalledWith(TOKEN, { confirmOwnership: true })
  })

  test("a visitor signs up first, and the tick goes on with the claim", async () => {
    const assign = vi.fn()
    vi.stubGlobal("location", { ...window.location, assign })
    renderPreview(false)
    await userEvent.click(await screen.findByRole("checkbox"))
    await userEvent.click(screen.getByRole("button", { name: "Keep this site" }))
    expect(assign).toHaveBeenCalledWith(`/signup?redirect=${encodeURIComponent(`/import/${TOKEN}`)}`)
    expect(readPendingImport()).toEqual({ kind: "claim", token: TOKEN, confirmOwnership: true })
    vi.unstubAllGlobals()
    stubMemoryLocalStorage()
    writePendingImport({ kind: "claim", token: TOKEN, confirmOwnership: true })
    cleanup()

    renderPreview(true)
    await waitFor(() => expect(api.claimImportPreview).toHaveBeenCalledWith(TOKEN, { confirmOwnership: true }))
  })

  test("never offers the GitHub App", async () => {
    api.claimImportPreview.mockRejectedValue(new ApiRequestError("x", 409, "repository_app_required"))
    renderPreview(true)
    await userEvent.click(await screen.findByRole("checkbox"))
    await userEvent.click(screen.getByRole("button", { name: "Keep this site" }))
    await screen.findByText("Doxa needs access to this repository")
    expect(screen.queryByRole("link", { name: "Install the GitHub App" })).toBeNull()
  })

  test("a repository preview has no ownership box", async () => {
    api.getImportPreview.mockResolvedValue(PREVIEW)
    renderPreview(true)
    await screen.findByRole("button", { name: "Keep this site" })
    expect(screen.queryByRole("checkbox")).toBeNull()
  })
})

describe("the preview page", () => {
  test("links to the site and to each page to check on it", async () => {
    renderPreview(false)
    expect((await screen.findByRole("link", { name: "Open preview" })).getAttribute("href")).toBe("https://acme.doxa.page")
    expect(screen.getByRole("link", { name: "/page-1" }).getAttribute("href")).toBe("https://acme.doxa.page/page-1")
    expect(screen.getByText(/goes offline in about 2[34] hours/)).toBeTruthy()
  })

  test.each([
    ["expired", new ApiRequestError("x", 410, "import_expired"), "This preview expired"],
    ["claimed", new ApiRequestError("x", 409, "import_already_claimed"), "This site is already in an account"],
    ["rate limited", new ApiRequestError("x", 429, "github_rate_limited"), "GitHub is limiting requests"],
  ])("says that a preview is %s", async (_name, error, title) => {
    api.getImportPreview.mockRejectedValue(error)
    renderPreview(false)
    expect(await screen.findByRole("heading", { name: title }, { timeout: 5_000 })).toBeTruthy()
  }, 10_000)

  test("a failed import goes back to the paste box with the repository", async () => {
    api.getImportPreview.mockResolvedValue(
      docsImport({ kind: "preview", projectId: null, status: "failed", error: { code: "too_many_files", message: "" } }),
    )
    renderPreview(false)
    const link = await screen.findByRole("link", { name: "Import docs" })
    expect(link.getAttribute("href")).toBe("/import?repo=acme%2Fdocs")
  })

  test("a private repository goes on with an account, and the dialog has the link", async () => {
    const message = "These docs come from the GitHub repository acme/docs. Install the Doxa GitHub App on it, then try again."
    api.getImportPreview.mockResolvedValue(
      docsImport({
        kind: "preview",
        projectId: null,
        status: "failed",
        sourceSiteUrl: "https://docs.acme.com/",
        error: { code: "repository_app_required", message },
      }),
    )
    renderPreview(false)
    expect(await screen.findByText(message)).toBeTruthy()
    const link = screen.getByRole("link", { name: "Import with an account" })
    expect(new URL(link.getAttribute("href") ?? "", "https://doxa.so").searchParams.get("redirect")).toBe(
      "/dashboard/projects/new?start=import",
    )
    link.addEventListener("click", (event) => event.preventDefault())
    await userEvent.click(link)
    expect(readPendingImport()).toEqual({ kind: "new", link: "https://docs.acme.com/", name: "" })
  })

  test("lists the pages that differ from the live docs, with a link to both pages", async () => {
    api.getImportPreview.mockResolvedValue({ ...PREVIEW, sourceSiteUrl: "https://docs.acme.com/", comparison: comparison() })
    renderPreview(false)
    const section = await screen.findByRole("region", { name: "Comparison with the live site" })
    expect(section.textContent).toContain("2 of 3 pages match the live site. 1 page differs.")
    expect(section.textContent).toContain("Image, only on the live sitediagram.avif")
    expect(section.textContent).toContain("Text, only on DoxaInstall the old package.")
    expect(within(section).getByRole("link", { name: "Live page /install" }).getAttribute("href")).toBe("https://docs.acme.com/install")
    expect(within(section).getByRole("link", { name: "Doxa page /install" }).getAttribute("href")).toBe("https://acme.doxa.page/install")
    expect(screen.queryByRole("button", { name: "Compare again" })).toBeNull()
  })

  test("without the address of the live docs, there is no comparison", async () => {
    renderPreview(false)
    await screen.findByRole("region", { name: "Import report" })
    expect(screen.queryByRole("region", { name: "Comparison with the live site" })).toBeNull()
  })
})
