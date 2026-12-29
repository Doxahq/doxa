// @vitest-environment jsdom
import { DOCS_IMPORT_TOOLS, docsImportErrorCodeSchema } from "@doxahq/contracts/docs-import"
import { QueryObserver, QueryClient } from "@tanstack/react-query"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"

vi.mock("~/lib/docs-import-api", () => ({ getImportPreview: vi.fn(), getProjectImport: vi.fn() }))

import { ApiRequestError } from "~/lib/api-errors"
import { getImportPreview } from "~/lib/docs-import-api"
import { comparisonProgress, comparisonState, comparisonSummary, sitePageUrl } from "~/lib/docs-import/comparison-model"
import { importLinkError, importLinkFromSearch, importLinkKind, importLinkOf, siteLinkError } from "~/lib/docs-import/import-link"
import {
  currentReport,
  currentUrlCheck,
  importErrorView,
  importFailureView,
  importPollInterval,
  previewLoadFailure,
  previewTimeLeft,
  reportSections,
  syncChangesText,
  urlCheckSummary,
} from "~/lib/docs-import/import-model"
import { importToolName, lookupSummary, siteReadHint, soonToolText } from "~/lib/docs-import/import-tools"
import { parseOldUrls } from "~/lib/docs-import/old-urls"
import { importPreviewQueryOptions } from "~/lib/queries/docs-import"

import { comparison, docsImport, importReport, reportList, siteLookup, urlCheck } from "./fixtures/docs-import"

describe("the link box", () => {
  test("accepts the links that the API accepts, and explains the others", () => {
    for (const link of ["acme/docs", "github.com/acme/docs", "https://github.com/acme/docs/tree/main/docs", "docs.acme.com", "https://acme.com/docs/intro?x=1"]) {
      expect(importLinkError(link), link).toBeNull()
    }
    expect(importLinkError("  ")).toContain("Paste the address")
    for (const link of ["https://gitlab.com/acme/docs", "http://127.0.0.1/docs", "docs"]) {
      expect(importLinkError(link), link).toContain("not a docs address or a GitHub repository")
    }
    expect(siteLinkError("acme.com/docs")).toBeNull()
    expect(siteLinkError("github.com/acme/docs")).toContain("not the address of a docs site")
  })

  test("tells a GitHub link from the address of a docs site, in the order of the API", () => {
    for (const link of ["acme/docs", "github.com/acme/docs", "https://github.com/acme/docs/tree/main/docs"]) {
      expect(importLinkKind(link), link).toBe("repository")
    }
    for (const link of ["docs.acme.com", "acme.com/docs", "https://acme.gitbook.io/docs/start"]) {
      expect(importLinkKind(link), link).toBe("site")
    }
    for (const link of ["", "docs", "http://127.0.0.1/docs", "https://gitlab.com/acme/docs", `docs.acme.com/${"a".repeat(500)}`]) {
      expect(importLinkKind(link), link).toBeNull()
    }
  })

  test("reads ?repo=, and ignores a value that is no link to docs", () => {
    expect(importLinkFromSearch("?repo=acme/docs&utm_source=x")).toBe("acme/docs")
    expect(importLinkFromSearch("?repo=docs.acme.com")).toBe("docs.acme.com")
    expect(importLinkFromSearch("?repo=javascript:alert(1)")).toBeNull()
    expect(importLinkFromSearch("")).toBeNull()
  })
})

test("the link to start again is the one that the person knows", () => {
  const found = { repository: "acme/docs", ref: "main", path: "docs", sourceSiteUrl: null }
  expect(importLinkOf(found)).toBe("https://github.com/acme/docs/tree/main/docs")
  expect(importLinkOf({ ...found, sourceSiteUrl: "https://docs.acme.com/" })).toBe("https://docs.acme.com/")
})

describe("polling", () => {
  test("asks again only while an import runs", () => {
    expect(importPollInterval([docsImport({ status: "queued" })])).toBeGreaterThan(0)
    expect(importPollInterval([docsImport(), docsImport({ kind: "sync", status: "running" })])).toBeGreaterThan(0)
    expect(importPollInterval([docsImport(), null])).toBe(false)
    expect(importPollInterval([docsImport({ status: "failed" }), undefined])).toBe(false)
  })

  test("goes on until the comparison with the live docs ends", () => {
    const waiting = docsImport({ sourceSiteUrl: "https://docs.acme.com/" })
    expect(importPollInterval([waiting])).toBeGreaterThan(0)
    expect(importPollInterval([{ ...waiting, comparison: comparison({ status: "running" }) }])).toBeGreaterThan(0)
    expect(importPollInterval([{ ...waiting, comparison: comparison() }])).toBe(false)
    expect(importPollInterval([{ ...waiting, comparison: comparison({ status: "failed" }) }])).toBe(false)
    expect(importPollInterval([{ ...waiting, status: "failed" }])).toBe(false)
  })

  describe("a preview", () => {
    let queryClient: QueryClient
    let stop: () => void

    beforeEach(() => {
      vi.useFakeTimers()
      queryClient = new QueryClient()
      vi.mocked(getImportPreview).mockReset()
    })
    afterEach(() => {
      stop()
      queryClient.clear()
      vi.useRealTimers()
    })

    test("stops when the site is ready", async () => {
      vi.mocked(getImportPreview)
        .mockResolvedValueOnce(docsImport({ kind: "preview", status: "running" }))
        .mockResolvedValue(docsImport({ kind: "preview" }))
      stop = new QueryObserver(queryClient, importPreviewQueryOptions("t")).subscribe(() => undefined)
      await vi.advanceTimersByTimeAsync(30_000)
      expect(getImportPreview).toHaveBeenCalledTimes(2)
    })

    test("stops when the preview expired while it ran", async () => {
      vi.mocked(getImportPreview)
        .mockResolvedValueOnce(docsImport({ kind: "preview", status: "running" }))
        .mockRejectedValue(new ApiRequestError("Expired", 410, "import_expired"))
      stop = new QueryObserver(queryClient, importPreviewQueryOptions("t")).subscribe(() => undefined)
      await vi.advanceTimersByTimeAsync(30_000)
      expect(getImportPreview).toHaveBeenCalledTimes(2)
    })
  })
})

describe("failures", () => {
  test("every error code has a title and a next step", () => {
    for (const code of docsImportErrorCodeSchema.options) {
      const view = importFailureView({ code, message: "" })
      expect(view.title, code).toBeTruthy()
      expect(view.description, code).toBeTruthy()
    }
  })

  test("names the docs tool, the site or the repository that the server found", () => {
    const message = "These docs come from the GitHub repository acme/docs."
    for (const code of ["docs_tool_unsupported", "docs_site_unreadable", "repository_unknown", "repository_app_required"]) {
      expect(importFailureView({ code, message }).description, code).toBe(message)
    }
    expect(importFailureView({ code: "docs_not_found", message }).description).not.toBe(message)
  })

  test("a private repository needs the GitHub App; an unknown error keeps the server's message", () => {
    expect(importErrorView(new ApiRequestError("x", 409, "repository_app_required")).action).toBe("install_app")
    expect(importErrorView(new ApiRequestError("Teams are full.", 403, "team_full")).description).toBe("Teams are full.")
    expect(importErrorView(new TypeError("fetch failed")).title).toBe("Doxa did not answer")
  })

  test("a blocked site names DoxaImporter and the GitHub way; a large site keeps the server's count", () => {
    const blocked = importFailureView({ code: "docs_site_blocked", message: "docs.acme.com asked for a captcha." })
    expect(blocked.description).toContain("allow DoxaImporter in the bot settings")
    expect(blocked.description).toContain("paste the GitHub link")
    const message = "docs.acme.com has 7,200 pages. Doxa imports up to 5,000."
    expect(importFailureView({ code: "site_too_large", message }).description).toBe(message)
    expect(importFailureView({ code: "site_too_large", message: "" }).description).toContain("5,000 pages")
    expect(importFailureView({ code: "ownership_not_confirmed", message: "" }).description).toContain("Tick the box")
  })

  test("an unknown preview link reads as expired", () => {
    expect(previewLoadFailure(new ApiRequestError("Not found", 404, "not_found")).title).toBe("This preview expired")
    expect(previewLoadFailure(new ApiRequestError("x", 409, "import_already_claimed")).title).toContain("already in an account")
  })
})

describe("the report", () => {
  test("shows only the lists that hold something", () => {
    expect(reportSections(importReport(), "repository")).toEqual([])
    const report = importReport({ brokenLinks: reportList(2), skipped: reportList(1), keptPages: reportList(1) })
    expect(reportSections(report, "repository").map((section) => section.id)).toEqual(["keptPages", "brokenLinks", "skipped"])
  })

  test("a site import names the site, not a repository", () => {
    const report = importReport({ brokenLinks: reportList(1), missingImages: reportList(1) })
    const words = reportSections(report, "site").map((section) => section.description).join(" ")
    expect(words).not.toContain("repository")
    expect(words).toContain("the site does not have")
    expect(syncChangesText(importReport({ changes: { added: 0, updated: 0, removed: 0 } }), "site")).toBe(
      "Nothing changed on the site.",
    )
  })

  test("comes from the last finished sync, else from the import", () => {
    const first = docsImport()
    const synced = docsImport({ kind: "sync", report: importReport({ pageCount: 313 }) })
    const state = { import: first, adoption: null, latestSync: synced, domainLocked: true }
    expect(currentReport(state)?.pageCount).toBe(313)
    expect(currentReport({ ...state, latestSync: { ...synced, status: "failed", report: null } })?.pageCount).toBe(312)
  })

  test("the newest URL check wins", () => {
    const old = docsImport({ urlCheck: urlCheck({ missingCount: 4 }) })
    const sync = docsImport({ kind: "sync", urlCheck: urlCheck({ checkedAt: "2026-12-24T11:00:00.000Z", missingCount: 0 }) })
    expect(currentUrlCheck({ import: old, adoption: null, latestSync: sync, domainLocked: false })?.missingCount).toBe(0)
    expect(currentUrlCheck({ import: docsImport({ urlCheck: null }), adoption: null, latestSync: null, domainLocked: true })).toBeNull()
  })

  test("says what a sync and a URL check found", () => {
    expect(syncChangesText(importReport({ changes: { added: 1, updated: 5, removed: 0 } }), "repository")).toBe(
      "Added 1 page, updated 5, removed 0.",
    )
    expect(syncChangesText(importReport({ changes: { added: 0, updated: 0, removed: 0 } }), "repository")).toContain("Nothing changed")
    expect(urlCheckSummary(urlCheck({ total: 1312, missingCount: 2 }))).toBe("1,310 of 1,312 old URLs open a page.")
    expect(urlCheckSummary(urlCheck({ total: 12, missingCount: 0 }))).toBe("All 12 old URLs open a page.")
  })

  test("counts down the life of a preview", () => {
    const now = Date.parse("2026-12-24T10:00:00Z")
    expect(previewTimeLeft("2026-12-25T09:50:00Z", now)).toBe("about 24 hours")
    expect(previewTimeLeft("2026-12-24T10:20:00Z", now)).toBe("20 minutes")
    expect(previewTimeLeft("2026-12-24T09:00:00Z", now)).toBeNull()
  })
})

describe("the comparison with the live docs", () => {
  test("knows if it can start, waits, runs or ended", () => {
    const sourceSiteUrl = "https://docs.acme.com/"
    expect(comparisonState(docsImport()).status).toBe("none")
    expect(comparisonState(docsImport({ sourceSiteUrl, status: "running" })).status).toBe("none")
    expect(comparisonState(docsImport({ sourceSiteUrl })).status).toBe("waiting")
    expect(comparisonState(docsImport({ sourceSiteUrl, comparison: comparison() })).status).toBe("ready")
  })

  test("says how many pages match", () => {
    expect(comparisonSummary(comparison({ matched: 1_204, different: 0 }))).toBe("All 1,204 pages match the live site.")
    expect(comparisonSummary(comparison({ matched: 118, different: 2 }))).toBe("118 of 120 pages match the live site. 2 pages differ.")
    expect(comparisonSummary(comparison({ matched: 1, different: 1, unreadable: 1 }))).toBe(
      "1 of 3 pages match the live site. 1 page differs. Doxa could not compare 1 page.",
    )
    const running = { status: "running", pageCount: 120, matched: 0, different: 0 } as const
    expect(comparisonProgress(comparison(running))).toBe("Doxa opens the live pages")
    expect(comparisonProgress(comparison({ ...running, matched: 40, unreadable: 8 }))).toBe("Compared 48 of 120 pages")
  })

  test("keeps the folder of a site in the page address", () => {
    expect(sitePageUrl("https://acme.com/docs/", "/install")).toBe("https://acme.com/docs/install")
    expect(sitePageUrl("https://acme.doxa.page", "/")).toBe("https://acme.doxa.page/")
  })
})

describe("old URLs", () => {
  test("reads lines, drops repeats and counts the lines without a URL", () => {
    expect(parseOldUrls("https://docs.acme.com/a\n/b\n/b\nhello\n")).toEqual({
      urls: ["https://docs.acme.com/a", "/b"],
      ignoredCount: 1,
      error: null,
    })
    expect(parseOldUrls("  ")).toEqual({ urls: [], ignoredCount: 0, error: null })
    expect(parseOldUrls("hello").error).toContain("Each line")
  })

  test("reads the pages of a sitemap, not its images", () => {
    const xml = `<?xml version="1.0"?>
      <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
        <url><loc>https://docs.acme.com/a?x=1&amp;y=2</loc><image:image><image:loc>https://docs.acme.com/a.png</image:loc></image:image></url>
        <url><loc> https://docs.acme.com/b </loc></url>
      </urlset>`
    expect(parseOldUrls(xml).urls).toEqual(["https://docs.acme.com/a?x=1&y=2", "https://docs.acme.com/b"])
  })

  test("explains a sitemap index, broken XML and a list that is too long", () => {
    expect(parseOldUrls("<sitemapindex><sitemap><loc>https://a.com/s.xml</loc></sitemap></sitemapindex>").error).toContain("other sitemaps")
    expect(parseOldUrls("<urlset><url>").error).toContain("not complete")
    expect(parseOldUrls(Array.from({ length: 2_001 }, (_, i) => `/p${i}`).join("\n")).error).toContain("2,000")
  })
})

describe("the docs tools", () => {
  test("take their names from the contract", () => {
    for (const info of DOCS_IMPORT_TOOLS) expect(importToolName(info.tool)).toBe(info.name)
    expect(DOCS_IMPORT_TOOLS.map((info) => info.state)).toEqual(["ready", "ready", "soon", "soon", "soon", "soon"])
    expect(siteReadHint(DOCS_IMPORT_TOOLS[0])).toBe("Doxa reads your published GitBook site. No export, no GitHub.")
    expect(soonToolText(DOCS_IMPORT_TOOLS[2])).toBe("Fern import is coming.")
  })

  test("the lookup says what the link points to", () => {
    expect(lookupSummary(siteLookup())).toBe("GitBook docs found: Acme Docs, 54 pages")
    expect(lookupSummary(siteLookup({ tool: "mintlify", siteName: null, pageCount: 1 }))).toBe("Mintlify docs found: 1 page")
    expect(lookupSummary(siteLookup({ siteName: "  ", pageCount: null }))).toBe("GitBook docs found")
    expect(lookupSummary(siteLookup({ siteName: "x".repeat(200), pageCount: null }))).toHaveLength("GitBook docs found: ".length + 80)
    expect(lookupSummary({ kind: "repository", repository: "acme/docs", ref: null, path: null })).toBe("Repository found: acme/docs")
  })
})
