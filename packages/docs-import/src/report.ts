import { DOCS_IMPORT_LIMITS, type DocsImportReportItem, type DocsImportReportList } from "@doxahq/contracts/docs-import";

import { doxaIconName } from "./icons";

const MAX_TEXT = 300;

/** One list of the report. The count is exact, and the list keeps the first entries. */
class ReportList {
  private readonly seen = new Set<string>();
  private readonly items: DocsImportReportItem[] = [];

  add(item: DocsImportReportItem): void {
    const key = `${item.sourcePath}\n${item.href}\n${item.detail}`;
    if (this.seen.has(key)) return;
    this.seen.add(key);
    if (this.items.length < DOCS_IMPORT_LIMITS.maxReportItems) {
      this.items.push({ ...item, detail: shorten(item.detail), message: shorten(item.message) });
    }
  }

  toList(): DocsImportReportList {
    return { count: this.seen.size, items: this.items };
  }
}

export class ImportReport {
  private readonly icons = new Set<string>();
  readonly pagesToCheck = new ReportList();
  readonly brokenLinks = new ReportList();
  readonly missingImages = new ReportList();
  readonly skipped = new ReportList();

  /** An icon that Doxa does not have. One line for each icon, with the first page that shows it. */
  missingIcon(name: string, sourcePath: string, href: string | null): void {
    if (this.icons.has(name)) return;
    this.icons.add(name);
    this.skipped.add({ sourcePath, href, detail: `icon "${name}"`, message: "Doxa does not have this icon, so the site shows none in its place." });
  }
}

/** The name of an icon, or a line in the report when Doxa does not have it. */
export function reportedIcon(value: unknown, report: ImportReport, sourcePath: string, href: string | null): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const name = doxaIconName(value);
  if (!name) report.missingIcon(value.trim(), sourcePath, href);
  return name;
}

function shorten(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > MAX_TEXT ? `${line.slice(0, MAX_TEXT - 1)}…` : line;
}
