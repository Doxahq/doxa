import type { DocsImportComparison, DocsImportDto, DocsImportReport } from "@doxahq/contracts/docs-import";

/** A call must answer before the client gives up, and most imports take a few seconds. */
const WAIT_MS = 20_000;
const POLL_MS = 1_000;
/** Entries of each list that an agent gets. The counts stay exact. */
const MAX_ITEMS = 20;
/** Differences of each compared page. */
const MAX_DIFFERENCES = 5;

/** Reads the import until it ends, for up to 20 seconds. */
export async function waitForImport(
  started: DocsImportDto,
  read: () => Promise<DocsImportDto | null>,
): Promise<DocsImportDto> {
  const deadline = Date.now() + WAIT_MS;
  let current = started;
  while (isOpen(current) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    current = (await read()) ?? current;
  }
  return current;
}

function isOpen({ status }: DocsImportDto): boolean {
  return status === "queued" || status === "running";
}

/** Short lists, because a full report can fill the context of an agent. */
export function forAgent(value: DocsImportDto): DocsImportDto {
  return {
    ...value,
    report: value.report && shortReport(value.report),
    urlCheck: value.urlCheck && {
      ...value.urlCheck,
      results: value.urlCheck.results.filter(({ result }) => result === "missing").slice(0, MAX_ITEMS),
    },
    comparison: value.comparison && shortComparison(value.comparison),
  };
}

function shortComparison(comparison: DocsImportComparison): DocsImportComparison {
  const { pages, unreadablePages, onlyLive } = comparison;
  return {
    ...comparison,
    pages: pages.slice(0, MAX_ITEMS).map((page) => ({ ...page, differences: page.differences.slice(0, MAX_DIFFERENCES) })),
    unreadablePages: unreadablePages.slice(0, MAX_ITEMS),
    onlyLive: onlyLive && { ...onlyLive, urls: onlyLive.urls.slice(0, MAX_ITEMS) },
  };
}

function shortReport(report: DocsImportReport): DocsImportReport {
  const short = (list: DocsImportReport["skipped"]) => ({ ...list, items: list.items.slice(0, MAX_ITEMS) });
  return {
    ...report,
    pagesToCheck: short(report.pagesToCheck),
    brokenLinks: short(report.brokenLinks),
    missingImages: short(report.missingImages),
    skipped: short(report.skipped),
    ...(report.keptPages ? { keptPages: short(report.keptPages) } : {}),
  };
}
