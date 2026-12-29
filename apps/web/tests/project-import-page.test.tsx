// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import type { ProjectDocsImportDto } from "@doxahq/contracts/docs-import"

const api = vi.hoisted(() => ({
  getProjectImport: vi.fn(),
  getStartedImport: vi.fn(),
  syncProjectImport: vi.fn(),
  checkProjectImportUrls: vi.fn(),
  compareProjectImport: vi.fn(),
  acceptMissingImportUrls: vi.fn(),
  startProjectImport: vi.fn(),
  lookupDocsImport: vi.fn(),
  requestDocsImportTool: vi.fn(),
  adoptProjectImport: vi.fn(),
  updateImportChangeScope: vi.fn(),
}))
vi.mock("~/lib/docs-import-api", () => api)
const capture = vi.hoisted(() => vi.fn())
vi.mock("~/lib/analytics/capture-browser-event", () => ({ captureBrowserEvent: capture }))
const access = vi.hoisted(() => ({ canPublish: true, canChangeDomains: true }))
vi.mock("~/lib/dashboard/use-project-capabilities", () => ({
  useProjectCapabilities: () => ({
    role: "owner",
    can: (capability: string) => (capability === "domains.write" ? access.canChangeDomains : access.canPublish),
  }),
}))
const workspace = vi.hoisted(() => ({ githubRepositoryId: "repo-1" as string | null }))
vi.mock("~/lib/dashboard/use-project-workspace", () => ({
  useProjectWorkspace: () => ({ project: { githubRepositoryId: workspace.githubRepositoryId } }),
}))
vi.mock("~/lib/platform-api", async (original) => ({
  ...(await original<typeof import("~/lib/platform-api")>()),
  listRepositories: async () => [],
}))

import { ImportDocsDialog } from "~/components/dashboard/new-project/import-docs-dialog"
import { ProjectImportPage } from "~/components/dashboard/import/project-import-page"
import { ApiRequestError } from "~/lib/api-errors"
import { writeStartedImport } from "~/lib/docs-import/started-import"
import { readPendingImport, writePendingImport } from "~/lib/docs-import/pending-import"

import { comparison, docsImport, importReport, reportList, siteImport, siteLookup, urlCheck } from "./fixtures/docs-import"
import { renderInRouter } from "./fixtures/render-in-router"
import { stubMemoryLocalStorage } from "./support/memory-storage"

function state(overrides: Partial<ProjectDocsImportDto> = {}): ProjectDocsImportDto {
  return { import: docsImport(), adoption: null, latestSync: null, domainLocked: true, ...overrides }
}

beforeEach(() => {
  stubMemoryLocalStorage()
  vi.resetAllMocks()
  access.canPublish = true
  workspace.githubRepositoryId = "repo-1"
  access.canChangeDomains = true
  sessionStorage.clear()
  api.lookupDocsImport.mockResolvedValue(siteLookup())
  api.requestDocsImportTool.mockResolvedValue(undefined)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function renderPage(data: ProjectDocsImportDto) {
  api.getProjectImport.mockResolvedValue(data)
  return renderInRouter(<ProjectImportPage projectId="p1" />, { path: "/dashboard/projects/p1/import" })
}

describe("the import page", () => {
  test("shows the steps while the import runs, without a percentage", async () => {
    renderPage(state({ import: docsImport({ status: "running", report: null, urlCheck: null, siteUrl: null }) }))
    const steps = await screen.findByRole("region", { name: "Import progress" })
    expect(steps.querySelector('[aria-current="step"]')?.textContent).toContain("Import the docs")
    expect(steps.textContent).not.toContain("%")
    expect(screen.queryByRole("button", { name: "Sync again" })).toBeNull()
  })

  test("shortens a long list and opens each page in the editor", async () => {
    const report = importReport({ pagesToCheck: reportList(700, 500), missingImages: reportList(1) })
    renderPage(state({ import: docsImport({ report }) }))
    const section = await screen.findByRole("region", { name: "Import report" })
    expect(within(section).getAllByRole("listitem")).toHaveLength(8)
    expect(within(section).getByRole("link", { name: "/page-1" }).getAttribute("href")).toBe(
      "/dashboard/projects/p1/content?page=%2Fpage-1",
    )
    await userEvent.click(within(section).getByRole("button", { name: "Show all 500" }))
    expect(within(section).getAllByRole("listitem")).toHaveLength(500)
    expect(section.textContent).toContain("These are the first 500 of 700.")
  })

  test("says so when there is nothing to check", async () => {
    renderPage(state())
    expect(await screen.findByText(/Everything came over/)).toBeTruthy()
  })

  test("shows why an import failed, and starts again with the same repository", async () => {
    const failed = docsImport({ status: "failed", report: null, urlCheck: null, error: { code: "docs_not_found", message: "x" } })
    const { router } = renderPage(state({ import: failed }))
    expect(await screen.findByText("No GitBook or Mintlify docs found")).toBeTruthy()
    await userEvent.click(screen.getByRole("button", { name: "Change the link" }))
    await waitFor(() => expect(router.state.location.href).toBe("/dashboard/projects/new?start=import"))
    expect(readPendingImport()).toEqual({ kind: "new", link: "acme/docs", name: "" })
  })

  test("still shows why an import failed after the server deleted its project", async () => {
    writeStartedImport("p1", "imp_1")
    api.getProjectImport.mockRejectedValue(new ApiRequestError("Not found", 404, null))
    api.getStartedImport.mockResolvedValue(
      docsImport({
        status: "failed",
        projectId: null,
        ref: "main",
        path: "website/docs",
        error: { code: "docs_tool_unsupported", message: "This repository uses Docusaurus." },
      }),
    )
    renderInRouter(<ProjectImportPage projectId="p1" />, { path: "/dashboard/projects/p1/import" })
    expect(await screen.findByText(/This repository uses Docusaurus/)).toBeTruthy()
    expect(api.getStartedImport).toHaveBeenCalledWith("imp_1")
    await userEvent.click(screen.getByRole("button", { name: "Change the link" }))
    expect(readPendingImport()).toMatchObject({ link: "https://github.com/acme/docs/tree/main/website/docs" })
  })

  test("a person who cannot change the domain cannot unlock it", async () => {
    access.canChangeDomains = false
    renderPage(state())
    await screen.findByText("1 old URL opens nothing")
    expect(screen.getByRole("button", { name: "Check again" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: /Continue without/ })).toBeNull()
  })

  test("a viewer reads the report but gets no action", async () => {
    access.canPublish = false
    access.canChangeDomains = false
    renderPage(state())
    await screen.findByText("2 of 3 old URLs open a page.")
    expect(screen.queryByRole("button", { name: "Sync again" })).toBeNull()
    expect(screen.queryByRole("button", { name: /Continue without/ })).toBeNull()
    expect(screen.queryByLabelText("Check more old URLs")).toBeNull()
  })

  test("offers an owner to let Doxabot keep the docs up to date, with the recommended choice picked", async () => {
    api.adoptProjectImport.mockResolvedValue({
      adoption: { adoptedAt: "2026-12-28T10:00:00.000Z", changeScope: "fix", firstRunPublished: false },
      jobId: "job-1",
    })
    const { router } = renderPage(state())
    await userEvent.click(await screen.findByRole("button", { name: "Keep docs up to date" }))

    const dialog = await screen.findByRole("dialog", { name: "How much can Doxabot change?" })
    const choices = within(dialog).getAllByRole("radio")
    expect(choices.map((choice) => choice.getAttribute("aria-checked"))).toEqual(["false", "true", "false"])
    expect(within(dialog).getByRole("radio", { name: /Fix and fill gaps/ }).textContent).toContain("Recommended")
    await userEvent.click(within(dialog).getByRole("radio", { name: /Only fix mistakes/ }))
    await userEvent.click(within(dialog).getByRole("button", { name: "Start first run" }))

    await waitFor(() => expect(api.adoptProjectImport).toHaveBeenCalledWith("p1", { changeScope: "fix" }))
    await waitFor(() => expect(router.state.location.href).toBe("/dashboard/projects/p1/generations/job-1"))
  })

  test("asks to link the code first when the project has no repository", async () => {
    workspace.githubRepositoryId = null
    renderPage(state())
    await userEvent.click(await screen.findByRole("button", { name: "Keep docs up to date" }))
    const dialog = await screen.findByRole("dialog", { name: "How much can Doxabot change?" })
    expect(within(dialog).getByText("Connect your code repository first.")).toBeTruthy()
    expect(within(dialog).queryByRole("button", { name: "Start first run" })).toBeNull()
    expect(within(dialog).getByRole("button", { name: "Connect repository" })).toBeTruthy()
  })

  test("after the adoption, shows the choice and no longer syncs from the old site", async () => {
    renderPage(state({ adoption: { adoptedAt: "2026-12-28T10:00:00.000Z", changeScope: "fill", firstRunPublished: true } }))
    expect(await screen.findByText("Doxabot keeps these docs up to date")).toBeTruthy()
    expect(screen.getByText(/Your choice: Fix and fill gaps/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Sync again" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Keep docs up to date" })).toBeNull()
  })

  test("a person who cannot run Doxabot gets no adopt offer", async () => {
    access.canPublish = false
    renderPage(state())
    await screen.findByText("2 of 3 old URLs open a page.")
    expect(screen.queryByText("Keep these docs up to date")).toBeNull()
  })

  test("shows what the last sync changed", async () => {
    const sync = docsImport({ kind: "sync", report: importReport({ changes: { added: 2, updated: 0, removed: 1 }, keptPages: reportList(1) }) })
    renderPage(state({ latestSync: sync }))
    expect(await screen.findByText("Added 2 pages, updated 0, removed 1.")).toBeTruthy()
    expect(screen.getByRole("button", { name: /Pages kept/ })).toBeTruthy()
  })
})

describe("the comparison with the live docs", () => {
  const SITE = "https://docs.acme.com/"
  const section = () => screen.findByRole("region", { name: "Comparison with the live site" })

  test("asks for the address after an import from a GitHub link", async () => {
    api.compareProjectImport.mockResolvedValue(docsImport({ sourceSiteUrl: SITE }))
    renderPage(state())
    const field = within(await section()).getByLabelText("Address of your live docs")
    await userEvent.type(field, "github.com/acme/docs")
    await userEvent.click(screen.getByRole("button", { name: "Compare" }))
    expect(screen.getByRole("alert").textContent).toContain("not the address of a docs site")
    expect(api.compareProjectImport).not.toHaveBeenCalled()

    api.getProjectImport.mockResolvedValue(state({ import: docsImport({ sourceSiteUrl: SITE }) }))
    await userEvent.clear(field)
    await userEvent.type(field, "docs.acme.com")
    await userEvent.click(screen.getByRole("button", { name: "Compare" }))
    expect(api.compareProjectImport).toHaveBeenCalledWith("p1", { siteUrl: "docs.acme.com" })
    expect(await screen.findByText("The comparison starts in a moment")).toBeTruthy()
    expect(screen.queryByLabelText("Address of your live docs")).toBeNull()
  })

  test("shows the counts while it runs, then compares again with the same address", async () => {
    const running = comparison({ status: "running", pageCount: 120, matched: 30, different: 2, pages: [] })
    renderPage(state({ import: docsImport({ sourceSiteUrl: SITE, comparison: running }) }))
    expect((await section()).textContent).toContain("Compared 32 of 120 pages")
    expect(screen.queryByRole("button", { name: "Compare again" })).toBeNull()
    cleanup()

    api.compareProjectImport.mockResolvedValue(docsImport({ sourceSiteUrl: SITE }))
    renderPage(state({ import: docsImport({ sourceSiteUrl: SITE, comparison: comparison() }) }))
    await userEvent.click(await screen.findByRole("button", { name: "Compare again" }))
    expect(api.compareProjectImport).toHaveBeenCalledWith("p1", {})
  })

  test("shows the first differences of a page, then all that Doxa kept", async () => {
    const differences = Array.from({ length: 5 }, (_, index) => ({ kind: "link" as const, side: "live" as const, detail: `/old-${index}` }))
    const page = { href: "/a", liveUrl: "https://docs.acme.com/a", differenceCount: 9, differences }
    renderPage(state({ import: docsImport({ sourceSiteUrl: SITE, comparison: comparison({ pages: [page] }) }) }))
    const region = await section()
    expect(region.textContent).toContain("/old-2")
    expect(region.textContent).not.toContain("/old-3")
    await userEvent.click(within(region).getByRole("button", { name: "Show all 5 differences" }))
    expect(region.textContent).toContain("/old-4")
    expect(region.textContent).toContain("These are the first 5 of 9 differences.")
  })

  test("lists the pages that it could not compare, and the pages only on the live site", async () => {
    const result = comparison({
      matched: 2,
      different: 0,
      unreadable: 1,
      pages: [],
      unreadablePages: [{ href: "/new", liveUrl: "https://docs.acme.com/new", reason: "not_found" }],
      onlyLive: { count: 1, urls: ["https://docs.acme.com/v1/start"] },
      message: "The live site answers slowly, so Doxa did not compare all pages.",
    })
    renderPage(state({ import: docsImport({ sourceSiteUrl: SITE, comparison: result }) }))
    const region = await section()
    expect(region.textContent).toContain("The live site has no page at this address.")
    expect(region.textContent).toContain("answers slowly")
    await userEvent.click(within(region).getByRole("button", { name: /Pages only on the live site/ }))
    expect(within(region).getByRole("link", { name: "https://docs.acme.com/v1/start" })).toBeTruthy()
  })

  test("after a failure, the person can correct the address", async () => {
    const failed = comparison({ status: "failed", pages: [], message: "docs.acme.com did not answer Doxa. Try again later." })
    renderPage(state({ import: docsImport({ sourceSiteUrl: SITE, comparison: failed }) }))
    const region = await section()
    expect(region.textContent).toContain("did not answer Doxa")
    expect(within(region).getByLabelText<HTMLInputElement>("Address of your live docs").value).toBe(SITE)
  })

  test("a viewer sees the result, but gets no form", async () => {
    access.canPublish = false
    renderPage(state({ import: docsImport({ sourceSiteUrl: SITE, comparison: comparison() }) }))
    await section()
    expect(screen.queryByRole("button", { name: "Compare again" })).toBeNull()
    cleanup()
    renderPage(state())
    await screen.findByRole("region", { name: "Old URLs" })
    expect(screen.queryByRole("region", { name: "Comparison with the live site" })).toBeNull()
  })
})

describe("old URLs", () => {
  test("lists the missing ones first, with a way to add a redirect", async () => {
    renderPage(state())
    const section = await screen.findByRole("region", { name: "Old URLs" })
    expect(within(section).getAllByRole("listitem").map((row) => row.textContent)).toEqual([
      "Missing/oldAdd a redirect",
      "Same URL/start",
      "Redirect/moved → /new",
    ])
    expect(within(section).getByRole("link", { name: "Add a redirect" }).getAttribute("href")).toBe(
      "/dashboard/projects/p1/site/redirects",
    )
  })

  test("sends the pasted URLs, and explains a text without one", async () => {
    api.checkProjectImportUrls.mockResolvedValue(urlCheck())
    renderPage(state())
    const field = await screen.findByLabelText("Check more old URLs")
    await userEvent.type(field, "hello")
    await userEvent.click(screen.getByRole("button", { name: "Check these URLs" }))
    expect((await screen.findByRole("alert")).textContent).toContain("Each line must be a URL")
    expect(api.checkProjectImportUrls).not.toHaveBeenCalled()
    await userEvent.clear(field)
    await userEvent.type(field, "/a{enter}/b")
    await userEvent.click(screen.getByRole("button", { name: "Check these URLs" }))
    await waitFor(() => expect(api.checkProjectImportUrls).toHaveBeenCalledWith("p1", { urls: ["/a", "/b"] }))
  })

  test("goes on without the missing URLs, and then says so", async () => {
    api.acceptMissingImportUrls.mockResolvedValue(undefined)
    renderPage(state())
    const button = await screen.findByRole("button", { name: "Continue without this URL" })
    api.getProjectImport.mockResolvedValue(
      state({ import: docsImport({ urlCheck: urlCheck({ acceptedAt: "2026-12-24T10:05:00.000Z" }) }), domainLocked: false }),
    )
    await userEvent.click(button)
    expect(await screen.findByText("You chose to continue without 1 URL")).toBeTruthy()
    expect(screen.getByText("The DNS record is ready")).toBeTruthy()
  })
})

test("the question sends one choice and nothing else", async () => {
  renderPage(state())
  await userEvent.click(await screen.findByRole("button", { name: "Git sync" }))
  expect(capture).toHaveBeenCalledWith("import_blocker_selected", { blocker: "git_sync" })
  expect(screen.getByText(/Thank you/)).toBeTruthy()
})

describe("the import dialog", () => {
  function renderDialog(teamId: string | null = null) {
    return renderInRouter(<ImportDocsDialog open teamId={teamId} onOpenChange={() => undefined} />, {
      path: "/dashboard/projects/new",
    })
  }

  const REPOSITORY_LOOKUP = { kind: "repository", repository: "acme/docs", ref: null, path: null } as const

  test("waits for the lookup: no project name and no import before Doxa found the docs", async () => {
    let answer: (value: unknown) => void = () => undefined
    api.lookupDocsImport.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    renderDialog()
    const field = await screen.findByLabelText("Docs address")
    expect(screen.getByText("Any page of your docs works.")).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Import docs" }).disabled).toBe(true)
    await userEvent.type(field, "docs.acme.com")
    expect(await screen.findByText("Looking for your docs…")).toBeTruthy()
    expect(screen.queryByLabelText(/Project name/)).toBeNull()
    answer(siteLookup())
    expect(await screen.findByText("GitBook docs found: Acme Docs, 54 pages")).toBeTruthy()
    expect(screen.getByLabelText<HTMLInputElement>("Project name").value).toBe("Acme Docs")
    expect(screen.getByText("From your docs settings. You can change it later.")).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Import 54 pages" }).disabled).toBe(false)
  })

  test("a link that Doxa cannot read says why on Enter", async () => {
    renderDialog()
    await userEvent.type(await screen.findByLabelText("Docs address"), "not a link{Enter}")
    expect(screen.getByRole("alert").textContent).toContain("This is not a docs address")
    expect(api.lookupDocsImport).not.toHaveBeenCalled()
  })

  test("starts the import in the workspace and opens its page", async () => {
    api.lookupDocsImport.mockResolvedValue(REPOSITORY_LOOKUP)
    api.startProjectImport.mockResolvedValue(docsImport({ status: "queued", projectId: "p7" }))
    const { router } = renderDialog("0b0e5a4c-1f58-4a54-9d8a-0d5b1a3c6a11")
    await userEvent.type(await screen.findByLabelText("Docs address"), "github.com/acme/docs")
    expect(await screen.findByText("Repository found: acme/docs")).toBeTruthy()
    expect(screen.queryByRole("checkbox")).toBeNull()
    await userEvent.click(screen.getByRole("button", { name: "Import docs" }))
    await waitFor(() => expect(router.state.location.pathname).toBe("/dashboard/projects/p7/import"))
    expect(api.startProjectImport).toHaveBeenCalledWith({
      repository: "github.com/acme/docs",
      teamId: "0b0e5a4c-1f58-4a54-9d8a-0d5b1a3c6a11",
    })
  })

  test("offers the GitHub App, and comes back with the link still filled in", async () => {
    api.lookupDocsImport.mockResolvedValue({ ...REPOSITORY_LOOKUP, repository: "acme/private-docs" })
    api.startProjectImport.mockRejectedValue(new ApiRequestError("x", 409, "repository_app_required"))
    renderDialog()
    await userEvent.click(await screen.findByRole("button", { name: "Docs on GitHub? Import the repository" }))
    expect(screen.getByRole("heading", { name: "Import from a GitHub repository" })).toBeTruthy()
    await userEvent.type(screen.getByLabelText("GitHub repository"), "acme/private-docs")
    await userEvent.type(await screen.findByLabelText(/Project name/), "Acme")
    await userEvent.click(screen.getByRole("button", { name: "Import docs" }))
    const install = await screen.findByRole("link", { name: "Install the GitHub App" })
    install.addEventListener("click", (event) => event.preventDefault())
    await userEvent.click(install)
    expect(readPendingImport()).toEqual({ kind: "new", link: "acme/private-docs", name: "Acme" })

    cleanup()
    renderDialog()
    expect((await screen.findByLabelText<HTMLInputElement>("GitHub repository")).value).toBe("acme/private-docs")
    expect((await screen.findByLabelText<HTMLInputElement>(/Project name/)).value).toBe("Acme")
    expect(readPendingImport()).toBeNull()
  })

  test("a marker of a public preview does not fill the dialog", async () => {
    writePendingImport({ kind: "claim", token: "t" })
    renderDialog()
    expect((await screen.findByLabelText<HTMLInputElement>("Docs address")).value).toBe("")
  })

  test("a docs address needs the ownership box, then sends it", async () => {
    api.startProjectImport.mockResolvedValue(siteImport({ status: "queued", projectId: "p8" }))
    const { router } = renderDialog()
    await userEvent.type(await screen.findByLabelText("Docs address"), "docs.acme.com")
    await userEvent.click(await screen.findByRole("button", { name: "Import 54 pages" }))
    const box = screen.getByRole("checkbox", { name: "I own these docs, or I have the right to copy them." })
    expect(screen.getByRole("alert").textContent).toBe("Tick this box to confirm that you may copy these docs.")
    expect(document.activeElement).toBe(box)
    expect(screen.getByRole("button", { name: "Import 54 pages" }).getAttribute("aria-describedby")).toBe("import-ownership-missing")
    expect(api.startProjectImport).not.toHaveBeenCalled()
    await userEvent.click(box)
    expect(screen.queryByRole("alert")).toBeNull()
    await userEvent.click(screen.getByRole("button", { name: "Import 54 pages" }))
    await waitFor(() => expect(router.state.location.pathname).toBe("/dashboard/projects/p8/import"))
    expect(api.startProjectImport).toHaveBeenCalledWith({ repository: "docs.acme.com", confirmOwnership: true, name: "Acme Docs" })
  })

  test("a lookup that points to no docs keeps the import closed", async () => {
    api.lookupDocsImport.mockRejectedValue(new ApiRequestError("x", 422, "docs_site_blocked"))
    renderDialog()
    await userEvent.type(await screen.findByLabelText("Docs address"), "docs.acme.com")
    expect(await screen.findByText("The site did not let Doxa in.")).toBeTruthy()
    expect(screen.queryByRole("checkbox")).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Import docs" }).disabled).toBe(true)
  })

  test("a lookup that Doxa did not answer still lets the import start", async () => {
    api.lookupDocsImport.mockRejectedValue(new TypeError("Failed to fetch"))
    renderDialog()
    await userEvent.type(await screen.findByLabelText("Docs address"), "docs.acme.com")
    expect(await screen.findByText("Doxa did not answer.")).toBeTruthy()
    expect(screen.getByRole("checkbox")).toBeTruthy()
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Import docs" }).disabled).toBe(false)
  })

  test("a ready tool shows its example address; the lookup names the docs", async () => {
    renderDialog()
    const tools = within(await screen.findByRole("group", { name: "Works with" }))
    expect(tools.getAllByRole("button").map((chip) => chip.textContent)).toEqual([
      "GitBook",
      "Mintlify",
      "FernSoon",
      "ReadMeSoon",
      "DocusaurusSoon",
      "MkDocsSoon",
    ])
    await userEvent.click(tools.getByRole("button", { name: "GitBook" }))
    expect(screen.getByLabelText<HTMLInputElement>("Docs address").placeholder).toBe("acme.gitbook.io")
    expect(screen.getByText("Paste any page of your GitBook docs, such as acme.gitbook.io.")).toBeTruthy()
    await userEvent.type(screen.getByLabelText("Docs address"), "acme.gitbook.io")
    expect(await screen.findByText("GitBook docs found: Acme Docs, 54 pages")).toBeTruthy()
    expect(api.lookupDocsImport).toHaveBeenCalledTimes(1)
  })

  test("a tool that is not ready takes a request once", async () => {
    renderDialog()
    await userEvent.click(await screen.findByRole("button", { name: "FernSoon" }))
    expect(screen.getByText("Fern import is coming.")).toBeTruthy()
    expect(screen.getByText("Doxa imports docs from GitBook and Mintlify today.")).toBeTruthy()
    await userEvent.click(screen.getByRole("button", { name: "Tell me when it is ready" }))
    expect(await screen.findByText("Thanks. We will tell you when it is ready.")).toBeTruthy()
    expect(api.requestDocsImportTool).toHaveBeenCalledWith("fern")
    await userEvent.click(screen.getByRole("button", { name: "ReadMeSoon" }))
    await userEvent.click(screen.getByRole("button", { name: "FernSoon" }))
    expect(screen.queryByRole("button", { name: "Tell me when it is ready" })).toBeNull()
    expect(api.requestDocsImportTool).toHaveBeenCalledTimes(1)
    await userEvent.type(screen.getByLabelText("Docs address"), "d")
    expect(screen.queryByText("Fern import is coming.")).toBeNull()
  })

  test("switches to a GitHub repository and back", async () => {
    renderDialog()
    await userEvent.click(await screen.findByRole("button", { name: "Docs on GitHub? Import the repository" }))
    expect(screen.getByLabelText<HTMLInputElement>("GitHub repository").placeholder).toBe("github.com/acme/docs")
    expect(screen.queryByRole("group", { name: "Works with" })).toBeNull()
    await userEvent.click(screen.getByRole("button", { name: "Docs online? Paste their address instead" }))
    expect(screen.getByLabelText("Docs address")).toBeTruthy()
    expect(screen.getByRole("group", { name: "Works with" })).toBeTruthy()
  })

  test("a blocked site says how its owner lets Doxa in", async () => {
    api.startProjectImport.mockRejectedValue(new ApiRequestError("x", 422, "docs_site_blocked"))
    renderDialog()
    await userEvent.type(await screen.findByLabelText("Docs address"), "docs.acme.com")
    await userEvent.click(await screen.findByRole("checkbox"))
    await userEvent.click(screen.getByRole("button", { name: "Import 54 pages" }))
    expect((await screen.findByRole("alert")).textContent).toContain("allow DoxaImporter in the bot settings")
  })
})

describe("a site import", () => {
  test("names the site and the day that Doxa read it, and no repository or commit", async () => {
    renderPage(state({ import: siteImport() }))
    const notice = await screen.findByText("Imported from docs.acme.com")
    const text = notice.parentElement?.textContent ?? ""
    expect(text).toContain("Doxa read the site")
    expect(text).not.toMatch(/repository|commit/i)
  })

  test("a running sync reads the site again", async () => {
    renderPage(state({ import: siteImport(), latestSync: siteImport({ kind: "sync", status: "running", report: null }) }))
    expect(await screen.findByText("Doxa reads the site again")).toBeTruthy()
  })
})
