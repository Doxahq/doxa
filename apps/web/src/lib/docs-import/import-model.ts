import {
  DOCS_IMPORT_LIMITS,
  readyDocsImportToolNames,
  type DocsImportDto,
  type DocsImportErrorCode,
  type DocsImportReport,
  type DocsImportReportList,
  type DocsImportSourceKind,
  type DocsImportUrlCheck,
  type ProjectDocsImportDto,
} from "@doxahq/contracts/docs-import"

import { ApiRequestError } from "~/lib/api-errors"
import { CONTACT_EMAIL } from "~/lib/marketing/links"

/** How often the page asks for the state of a running import. */
const IMPORT_POLL_MS = 2_000
/** A comparison opens each live page, so it takes minutes. */
const COMPARISON_POLL_MS = 5_000

export function isImportRunning(value: DocsImportDto | null | undefined): boolean {
  return value?.status === "queued" || value?.status === "running"
}

/** True while the comparison with the live docs waits or runs. */
export function isComparisonRunning(value: DocsImportDto | null | undefined): boolean {
  if (value?.status !== "ready" || !value.sourceSiteUrl) return false
  return value.comparison === null || value.comparison.status === "running"
}

/** The refetch interval while an import or a comparison runs. False stops the poll. */
export function importPollInterval(imports: readonly (DocsImportDto | null | undefined)[]): number | false {
  if (imports.some(isImportRunning)) return IMPORT_POLL_MS
  return imports.some(isComparisonRunning) ? COMPARISON_POLL_MS : false
}

/** What the person can do about a failed import. */
export type ImportFailureAction = "install_app" | "other_link" | "try_again" | "none"

export interface ImportFailureView {
  title: string
  description: string
  action: ImportFailureAction
}

const FAILURES: Record<DocsImportErrorCode, ImportFailureView> = {
  repository_not_found: {
    title: "Repository not found",
    description: "Check the link. A private repository needs the Doxa GitHub App before Doxa can read it.",
    action: "other_link",
  },
  repository_app_required: {
    title: "Doxa needs access to this repository",
    description: "Install the Doxa GitHub App on this repository. It proves that you can use it, and lets Doxa read it.",
    action: "install_app",
  },
  repository_too_large: {
    title: "This repository is too large",
    description: `Doxa imports repositories of up to ${DOCS_IMPORT_LIMITS.maxRepositoryBytes / 1024 / 1024} MB. Move the docs into their own repository, then import that one.`,
    action: "other_link",
  },
  too_many_files: {
    title: "This repository has too many files",
    description: `Doxa imports up to ${DOCS_IMPORT_LIMITS.maxFiles.toLocaleString("en-US")} files. Move the docs into their own repository, then import that one.`,
    action: "other_link",
  },
  docs_not_found: {
    title: "No GitBook or Mintlify docs found",
    description: "Doxa looks for a SUMMARY.md, docs.json or mint.json file. If the docs are in a folder, paste a link to that folder.",
    action: "other_link",
  },
  docs_tool_unsupported: {
    title: "This docs tool is not supported yet",
    description: `Doxa imports docs from ${readyDocsImportToolNames()}.`,
    action: "other_link",
  },
  docs_site_unreadable: {
    title: "Doxa cannot open these docs",
    description: "Check the address, or paste the GitHub link of the docs.",
    action: "other_link",
  },
  docs_site_blocked: {
    title: "The site did not let Doxa in",
    description:
      "The site asked for a bot check, or its robots.txt does not allow Doxa. If you own the docs, allow DoxaImporter in the bot settings of your docs host, then try again. Or paste the GitHub link of the docs.",
    action: "other_link",
  },
  ownership_not_confirmed: {
    title: "Confirm that you may copy these docs",
    description: "Tick the box to confirm that you own these docs, or that you have the right to copy them.",
    action: "try_again",
  },
  site_too_large: {
    title: "This site is too large",
    description: `Doxa imports up to ${DOCS_IMPORT_LIMITS.maxSitePages.toLocaleString("en-US")} pages from a docs site, and a preview reads up to ${DOCS_IMPORT_LIMITS.previewSitePages.toLocaleString("en-US")}. Import a part of the docs, or paste the GitHub link of the docs.`,
    action: "other_link",
  },
  repository_unknown: {
    title: "Doxa found no repository for these docs",
    description: "The site does not name its GitHub repository. Paste the GitHub link of the docs.",
    action: "other_link",
  },
  github_rate_limited: {
    title: "GitHub is limiting requests",
    description: "Doxa asked GitHub too often. Wait a few minutes, then try again.",
    action: "try_again",
  },
  project_limit_reached: {
    title: "Project limit reached",
    description: "Delete a project that you do not use, or use another workspace.",
    action: "none",
  },
  preview_limit_reached: {
    title: "Too many requests",
    description: `You can start ${DOCS_IMPORT_LIMITS.previewsPerHour} previews an hour. Try again later, or sign up and import into a project.`,
    action: "try_again",
  },
  import_expired: {
    title: "This preview expired",
    description: `A preview stays online for ${DOCS_IMPORT_LIMITS.previewLifetimeHours} hours. Paste the link again to make a new one.`,
    action: "other_link",
  },
  import_not_ready: {
    title: "The import is not ready",
    description: "Wait until the import finishes, then try again.",
    action: "try_again",
  },
  import_already_claimed: {
    title: "This site is already in an account",
    description: "Somebody kept this site. If it was you, open it in your dashboard.",
    action: "none",
  },
  import_in_progress: {
    title: "An import is already running",
    description: "Wait until it finishes, then try again.",
    action: "try_again",
  },
  import_failed: {
    title: "The import failed",
    description: `Something went wrong on our side. Try again. If it fails again, write to ${CONTACT_EMAIL}.`,
    action: "try_again",
  },
  import_adopted: {
    title: "Doxa is the source of these docs",
    description: "You let Doxabot keep these docs up to date, so they no longer sync from the old site.",
    action: "none",
  },
  repository_required: {
    title: "Link your code first",
    description: "Link the GitHub repository that holds your code. Doxabot reads it to keep these docs up to date.",
    action: "none",
  },
  import_not_adopted: {
    title: "Doxabot is off for these docs",
    description: "Let Doxabot keep these docs up to date first.",
    action: "none",
  },
}

function isImportErrorCode(code: string | null): code is DocsImportErrorCode {
  return code !== null && Object.hasOwn(FAILURES, code)
}

/** For these errors, the server's message names the site, the tool or the repository, or the limit that it reached. */
const SERVER_WORDS: ReadonlySet<DocsImportErrorCode> = new Set([
  "docs_tool_unsupported",
  "docs_site_unreadable",
  "repository_unknown",
  "repository_app_required",
  "preview_limit_reached",
  "site_too_large",
])

/** The words for an import error. */
export function importFailureView(error: { code: string | null; message: string }): ImportFailureView {
  if (!isImportErrorCode(error.code)) {
    return { title: "The import did not start", description: error.message, action: "try_again" }
  }
  const view = FAILURES[error.code]
  return SERVER_WORDS.has(error.code) && error.message ? { ...view, description: error.message } : view
}

/** The words for a failed request. */
export function importErrorView(error: unknown): ImportFailureView {
  if (error instanceof ApiRequestError) return importFailureView(error)
  return {
    title: "Doxa did not answer",
    description: "Check your internet connection, then try again.",
    action: "try_again",
  }
}

/** A repository that is private or does not exist. GitHub gives one answer for both. */
export function isUnreadableRepository(error: unknown): boolean {
  return (
    error instanceof ApiRequestError && (error.code === "repository_not_found" || error.code === "repository_app_required")
  )
}

/** Why a preview link opens nothing. An unknown link and a deleted preview look the same: it is over. */
export function previewLoadFailure(error: unknown): ImportFailureView {
  if (error instanceof ApiRequestError && (error.status === 404 || error.status === 410) && !isImportErrorCode(error.code)) {
    return FAILURES.import_expired
  }
  return importErrorView(error)
}

export interface ReportSection {
  id: "pagesToCheck" | "brokenLinks" | "missingImages" | "skipped" | "keptPages"
  title: string
  description: string
  list: DocsImportReportList
}

/** The report lists that hold something, in the order that a person must read them. */
export function reportSections(report: DocsImportReport, sourceKind: DocsImportSourceKind): ReportSection[] {
  const fromSite = sourceKind === "site"
  const sections: (Omit<ReportSection, "list"> & { list: DocsImportReportList | undefined })[] = [
    {
      id: "keptPages",
      title: "Pages kept",
      description: "Your team edited these pages in Doxa, so the sync did not change them.",
      list: report.keptPages,
    },
    {
      id: "pagesToCheck",
      title: "Pages to check",
      description: "Some blocks on these pages did not come over as they were. Compare each page with your old docs.",
      list: report.pagesToCheck,
    },
    {
      id: "brokenLinks",
      title: "Broken links",
      description: fromSite
        ? "These links point to a page or a file that the site does not have."
        : "These links point to a page or a file that is not in the repository.",
      list: report.brokenLinks,
    },
    {
      id: "missingImages",
      title: "Missing images",
      description: fromSite
        ? "These images did not open, are too large, or have a type that Doxa does not support."
        : "These images are not in the repository, are too large, or have a type that Doxa does not support.",
      list: report.missingImages,
    },
    {
      id: "skipped",
      title: "Left out",
      description: "Doxa did not import these parts.",
      list: report.skipped,
    },
  ]
  return sections.filter((section): section is ReportSection => section.list !== undefined && section.list.count > 0)
}

/** The report on screen: the last finished sync, else the first import. */
export function currentReport(state: ProjectDocsImportDto): DocsImportReport | null {
  return (state.latestSync?.status === "ready" ? state.latestSync.report : null) ?? state.import?.report ?? null
}

/** The newest URL check. The first import and each sync can hold one. */
export function currentUrlCheck(state: ProjectDocsImportDto): DocsImportUrlCheck | null {
  const checks = [state.import?.urlCheck, state.latestSync?.urlCheck].filter((check) => check != null)
  return checks.sort((a, b) => b.checkedAt.localeCompare(a.checkedAt))[0] ?? null
}

/** "312 of 315 old URLs open a page." */
export function urlCheckSummary(check: DocsImportUrlCheck): string {
  if (check.total === 0) return "The import found no old URLs."
  if (check.missingCount === 0) {
    return check.total === 1 ? "The old URL opens a page." : `All ${formatCount(check.total)} old URLs open a page.`
  }
  return `${formatCount(check.total - check.missingCount)} of ${formatCount(check.total)} old URLs open a page.`
}

const COUNT = new Intl.NumberFormat("en-US")

export function formatCount(value: number): string {
  return COUNT.format(value)
}

/** "1 page", "1,204 pages". */
export function countOf(value: number, noun: string): string {
  return `${formatCount(value)} ${noun}${value === 1 ? "" : "s"}`
}

/** "Added 2 pages, updated 5, removed 1." */
export function syncChangesText(report: DocsImportReport, sourceKind: DocsImportSourceKind): string {
  const changes = report.changes
  if (!changes || changes.added + changes.updated + changes.removed === 0) {
    return sourceKind === "site" ? "Nothing changed on the site." : "Nothing changed in the repository."
  }
  return `Added ${countOf(changes.added, "page")}, updated ${formatCount(changes.updated)}, removed ${formatCount(changes.removed)}.`
}

/** "about 23 hours": how long a preview stays online. Null once it is over. */
export function previewTimeLeft(expiresAt: string, now: number = Date.now()): string | null {
  const minutes = Math.floor((Date.parse(expiresAt) - now) / 60_000)
  if (!(minutes > 0)) return null
  if (minutes < 60) return countOf(minutes, "minute")
  return `about ${countOf(Math.round(minutes / 60), "hour")}`
}
