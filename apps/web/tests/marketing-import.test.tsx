// @vitest-environment jsdom
import { cleanup, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { docsImportToolSchema } from "@doxahq/contracts/docs-import"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

const api = vi.hoisted(() => ({
  startImportPreview: vi.fn(),
  getImportPreview: vi.fn(),
  claimImportPreview: vi.fn(),
  lookupDocsImport: vi.fn(),
}))
vi.mock("~/lib/docs-import-api", () => api)

import { ImportBox } from "~/components/marketing/import/import-box"
import { ApiRequestError } from "~/lib/api-errors"
import { MIGRATE_TOOLS, migrateQuestions } from "~/lib/marketing/import"

import { docsImport, siteLookup } from "./fixtures/docs-import"
import { renderInRouter } from "./fixtures/render-in-router"

beforeEach(() => {
  vi.resetAllMocks()
  api.startImportPreview.mockResolvedValue({ token: "tok", import: docsImport({ kind: "preview", status: "queued" }) })
  api.lookupDocsImport.mockResolvedValue(siteLookup())
})
afterEach(() => {
  cleanup()
  window.history.replaceState(null, "", "/")
})

const field = () => screen.findByLabelText<HTMLInputElement>("Docs address or GitHub repository")
const start = () => userEvent.click(screen.getByRole("button", { name: /Preview my docs/ }))

describe("the paste box", () => {
  test("starts a preview from this page and opens its private link", async () => {
    const { router } = renderInRouter(<ImportBox entryPoint="migrate_gitbook" />)
    await userEvent.type(await field(), "acme/docs")
    await start()
    await waitFor(() => expect(router.state.location.pathname).toBe("/import/tok"))
    expect(api.startImportPreview).toHaveBeenCalledWith({ repository: "acme/docs", entryPoint: "migrate_gitbook" })
  })

  test("a lead link fills the box but starts nothing until the click", async () => {
    window.history.replaceState(null, "", "/import?repo=acme/docs")
    renderInRouter(<ImportBox entryPoint="import_page" />)
    await waitFor(async () => expect((await field()).value).toBe("acme/docs"))
    expect(api.startImportPreview).not.toHaveBeenCalled()
    await start()
    await waitFor(() =>
      expect(api.startImportPreview).toHaveBeenCalledWith({ repository: "acme/docs", entryPoint: "lead_link" }),
    )
  })

  test("starts from the address of the live docs", async () => {
    renderInRouter(<ImportBox entryPoint="import_page" />)
    await userEvent.type(await field(), "docs.acme.com")
    await start()
    await waitFor(() =>
      expect(api.startImportPreview).toHaveBeenCalledWith({ repository: "docs.acme.com", entryPoint: "import_page" }),
    )
  })

  test("a link that is no docs address and no repository sends nothing", async () => {
    renderInRouter(<ImportBox entryPoint="import_page" />)
    await userEvent.type(await field(), "https://gitlab.com/acme/docs")
    await start()
    expect(screen.getByRole("alert").textContent).toContain("not a docs address or a GitHub repository")
    expect(api.startImportPreview).not.toHaveBeenCalled()
  })

  test.each([
    ["repository_not_found", "Doxa cannot read this repository"],
    ["preview_limit_reached", "Too many requests"],
  ])("explains %s", async (code, text) => {
    api.startImportPreview.mockRejectedValue(new ApiRequestError("x", 429, code))
    renderInRouter(<ImportBox entryPoint="import_page" />)
    await userEvent.type(await field(), "acme/docs")
    await start()
    expect((await screen.findByRole("alert")).textContent).toContain(text)
  })
})

describe("the tools and the lookup", () => {
  const note = () => document.getElementById("import-repository-note")?.textContent ?? ""

  test("a ready tool picks its example address; a tool that is not ready only says so", async () => {
    renderInRouter(<ImportBox entryPoint="import_page" />)
    const tools = within(await screen.findByRole("group", { name: "Docs tools" }))
    expect(tools.getAllByRole("button").map((button) => button.textContent)).toEqual(["GitBookReady", "MintlifyReady"])
    expect(tools.getByText("Fern").parentElement?.textContent).toBe("FernComing soon")
    await userEvent.click(tools.getByRole("button", { name: /Mintlify/ }))
    expect((await field()).placeholder).toBe("acme.mintlify.app")
    expect(note()).toBe("Doxa reads your published Mintlify site. No export, no GitHub.")
  })

  test("says what a typed address points to, with one request, and picks its tool", async () => {
    renderInRouter(<ImportBox entryPoint="import_page" />)
    await userEvent.type(await field(), "docs.acme.com")
    await waitFor(() => expect(note()).toBe("GitBook docs found: Acme Docs, 54 pages"))
    expect(api.lookupDocsImport).toHaveBeenCalledTimes(1)
    expect(api.lookupDocsImport.mock.calls[0]?.[0]).toBe("docs.acme.com")
    expect(screen.getByRole("button", { name: /GitBook/ }).getAttribute("aria-pressed")).toBe("true")
  })

  test("asks at once after a paste, and never for a link that the API refuses", async () => {
    renderInRouter(<ImportBox entryPoint="import_page" />)
    await userEvent.type(await field(), "not a link")
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(api.lookupDocsImport).not.toHaveBeenCalled()
    await userEvent.clear(await field())
    await userEvent.click(await field())
    api.lookupDocsImport.mockResolvedValue({ kind: "repository", repository: "acme/docs", ref: null, path: null })
    await userEvent.paste("github.com/acme/docs")
    await waitFor(() => expect(note()).toBe("Repository found: acme/docs"), { timeout: 300 })
  })

  test("a newer address cancels the request of the older one", async () => {
    api.lookupDocsImport.mockImplementation((_link: string, signal: AbortSignal) => new Promise(() => signal.throwIfAborted()))
    renderInRouter(<ImportBox entryPoint="import_page" />)
    await userEvent.type(await field(), "docs.acme.com")
    await waitFor(() => expect(api.lookupDocsImport).toHaveBeenCalledTimes(1))
    const firstSignal: AbortSignal = api.lookupDocsImport.mock.calls[0]?.[1]
    expect(note()).toBe("Looking for your docs…")
    await userEvent.type(await field(), "/start")
    await waitFor(() => expect(api.lookupDocsImport).toHaveBeenCalledTimes(2))
    expect(firstSignal.aborted).toBe(true)
  })

  test("shows why a lookup failed, in the same place", async () => {
    api.lookupDocsImport.mockRejectedValue(new ApiRequestError("docs.acme.com asked for a captcha.", 422, "docs_site_blocked"))
    renderInRouter(<ImportBox entryPoint="import_page" />)
    await userEvent.type(await field(), "docs.acme.com")
    await waitFor(() => expect(note()).toContain("The site did not let Doxa in."))
    expect(note()).toContain("allow DoxaImporter")
  })
})

describe("the migrate pages", () => {
  test("cover each tool that the importer reads, and date the price of the old tool", () => {
    for (const tool of docsImportToolSchema.options) {
      const page = MIGRATE_TOOLS[tool]
      expect(page.blocks.length, tool).toBeGreaterThan(5)
      expect(page.price.readOn, tool).toMatch(/^\d{1,2} \w+ 20\d\d$/)
      // The page must say that there is no Git sync today.
      expect(migrateQuestions(page)[0]?.answer, tool).toMatch(/^Not today\./)
      // The import reads the published site, so GitHub is optional.
      expect(migrateQuestions(page).find((entry) => entry.question === "Do I need GitHub?")?.answer, tool).toMatch(/^No\./)
    }
  })
})
