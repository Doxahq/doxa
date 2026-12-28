import {
  DOCS_IMPORT_TOOLS,
  type DocsImportLookupDto,
  type DocsImportToolInfo,
} from "@doxahq/contracts/docs-import"

import { countOf } from "~/lib/docs-import/import-model"

export type ImportToolId = DocsImportToolInfo["tool"]

/** A site can name itself with any text, so the line stays short. */
const MAX_SITE_NAME_LENGTH = 80

/** "GitBook". The contract holds the one list of names. */
export function importToolName(tool: ImportToolId): string {
  return importToolInfo(tool)?.name ?? tool
}

export function importToolInfo(tool: ImportToolId): DocsImportToolInfo | undefined {
  return DOCS_IMPORT_TOOLS.find((info) => info.tool === tool)
}

/** The line under the tool tiles for a tool that Doxa imports. */
export function siteReadHint(info: DocsImportToolInfo): string {
  return `Doxa reads your published ${info.name} site. No export, no GitHub.`
}

/** The line under the docs address field, for the tool chip in use (or none). */
export function sitePasteHint(info: DocsImportToolInfo | null): string {
  return info?.state === "ready"
    ? `Paste any page of your ${info.name} docs, such as ${info.exampleAddress}.`
    : "Any page of your docs works."
}

/** "Fern import is coming." */
export function soonToolText(info: DocsImportToolInfo): string {
  return `${info.name} import is coming.`
}

/** "GitBook docs found: Acme Docs, 54 pages", or "Repository found: acme/docs". */
export function lookupSummary(lookup: DocsImportLookupDto): string {
  if (lookup.kind === "repository") return `Repository found: ${lookup.repository}`
  const siteName = lookup.siteName?.trim() ? shorten(lookup.siteName.trim()) : null
  const pages = lookup.pageCount === null ? null : countOf(lookup.pageCount, "page")
  const facts = [siteName, pages].filter((fact) => fact !== null)
  return `${importToolName(lookup.tool)} docs found${facts.length > 0 ? `: ${facts.join(", ")}` : ""}`
}

function shorten(text: string): string {
  return text.length > MAX_SITE_NAME_LENGTH ? `${text.slice(0, MAX_SITE_NAME_LENGTH - 1)}…` : text
}
