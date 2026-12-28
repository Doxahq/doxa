import type {
  DocsImportComparison,
  DocsImportDto,
  DocsImportLookupDto,
  DocsImportReport,
  DocsImportUrlCheck,
} from "@doxahq/contracts/docs-import"

const EMPTY = { count: 0, items: [] }

export function importReport(overrides: Partial<DocsImportReport> = {}): DocsImportReport {
  return {
    tool: "gitbook",
    docsPath: "docs",
    pageCount: 312,
    imageCount: 48,
    redirectCount: 12,
    pagesToCheck: EMPTY,
    brokenLinks: EMPTY,
    missingImages: EMPTY,
    skipped: EMPTY,
    ...overrides,
  }
}

/** A list of `count` items. The API sends at most `sent` of them. */
export function reportList(count: number, sent = count) {
  return {
    count,
    items: Array.from({ length: sent }, (_, index) => ({
      sourcePath: `docs/page-${index + 1}.md`,
      href: `/page-${index + 1}`,
      detail: "<Frame>",
      message: "Doxa kept the text of this block.",
    })),
  }
}

export function urlCheck(overrides: Partial<DocsImportUrlCheck> = {}): DocsImportUrlCheck {
  return {
    checkedAt: "2026-12-24T10:00:00.000Z",
    total: 3,
    missingCount: 1,
    results: [
      { from: "/start", result: "page", to: "/start" },
      { from: "/old", result: "missing", to: null },
      { from: "/moved", result: "redirect", to: "/new" },
    ],
    ...overrides,
  }
}

/** One page of three differs, in two places. */
export function comparison(overrides: Partial<DocsImportComparison> = {}): DocsImportComparison {
  return {
    status: "ready",
    siteUrl: "https://docs.acme.com/",
    startedAt: "2026-12-24T10:00:00.000Z",
    updatedAt: "2026-12-24T10:01:00.000Z",
    finishedAt: "2026-12-24T10:01:00.000Z",
    pageCount: 3,
    matched: 2,
    different: 1,
    unreadable: 0,
    pages: [
      {
        href: "/install",
        liveUrl: "https://docs.acme.com/install",
        differenceCount: 2,
        differences: [
          { kind: "image", side: "live", detail: "diagram.avif" },
          { kind: "text", side: "doxa", detail: "Install the old package." },
        ],
      },
    ],
    unreadablePages: [],
    onlyLive: null,
    message: null,
    ...overrides,
  }
}

export function docsImport(overrides: Partial<DocsImportDto> = {}): DocsImportDto {
  return {
    id: "imp_1",
    kind: "project",
    status: "ready",
    sourceKind: "repository",
    repository: "acme/docs",
    ref: null,
    path: null,
    commit: "0a1b2c3d",
    projectId: "p1",
    siteUrl: "https://acme.doxa.page",
    sourceSiteUrl: null,
    report: importReport(),
    urlCheck: urlCheck(),
    comparison: null,
    error: null,
    createdAt: "2026-12-24T09:59:00.000Z",
    finishedAt: "2026-12-24T10:00:00.000Z",
    expiresAt: null,
    ...overrides,
  }
}

/** An import that Doxa read from the published docs site, with no GitHub step. */
export function siteImport(overrides: Partial<DocsImportDto> = {}): DocsImportDto {
  return docsImport({
    sourceKind: "site",
    repository: "docs.acme.com",
    commit: "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
    sourceSiteUrl: "https://docs.acme.com/",
    ...overrides,
  })
}

export function siteLookup(overrides: Partial<Extract<DocsImportLookupDto, { kind: "site" }>> = {}): DocsImportLookupDto {
  return { kind: "site", tool: "gitbook", siteUrl: "https://docs.acme.com/", siteName: "Acme Docs", pageCount: 54, ...overrides }
}
