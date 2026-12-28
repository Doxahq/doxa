import type { DocsImportComparison, DocsImportDifference, DocsImportDto } from "@doxahq/contracts/docs-import"

import { countOf, formatCount } from "~/lib/docs-import/import-model"

/**
 * Where the comparison with the live docs is. `none`: Doxa knows no address
 * to compare with. `waiting`: it starts by itself in a moment.
 */
export type ComparisonState =
  | { status: "none" }
  | { status: "waiting" }
  | { status: DocsImportComparison["status"]; comparison: DocsImportComparison }

export function comparisonState(value: DocsImportDto): ComparisonState {
  if (value.status !== "ready" || !value.sourceSiteUrl) return { status: "none" }
  return value.comparison ? { status: value.comparison.status, comparison: value.comparison } : { status: "waiting" }
}

/** "118 of 120 pages match the live site. 2 pages differ." */
export function comparisonSummary(comparison: DocsImportComparison): string {
  const { matched, different, unreadable } = comparison
  const compared = matched + different + unreadable
  if (matched === compared) {
    return compared === 1 ? "The page matches the live site." : `All ${formatCount(compared)} pages match the live site.`
  }
  return [
    `${formatCount(matched)} of ${countOf(compared, "page")} match the live site.`,
    different > 0 ? `${countOf(different, "page")} ${different === 1 ? "differs" : "differ"}.` : null,
    unreadable > 0 ? `Doxa could not compare ${countOf(unreadable, "page")}.` : null,
  ]
    .filter(Boolean)
    .join(" ")
}

/** "Compared 48 of 120 pages". Before the first pages, Doxa looks for the start of the live docs. */
export function comparisonProgress({ pageCount, matched, different, unreadable }: DocsImportComparison): string {
  const compared = matched + different + unreadable
  return compared === 0 ? "Doxa opens the live pages" : `Compared ${formatCount(compared)} of ${countOf(pageCount, "page")}`
}

const KIND_LABELS: Record<DocsImportDifference["kind"], string> = {
  heading: "Heading",
  text: "Text",
  code: "Code",
  link: "Link",
  image: "Image",
  media: "Video or embed",
  order: "Headings in another order",
}

const SIDE_LABELS: Record<DocsImportDifference["side"], string | null> = {
  live: "only on the live site",
  doxa: "only on Doxa",
  both: null,
}

/** "Image, only on the live site". */
export function differenceLabel({ kind, side }: DocsImportDifference): string {
  return [KIND_LABELS[kind], SIDE_LABELS[side]].filter(Boolean).join(", ")
}

export const UNREADABLE_REASONS: Record<DocsImportComparison["unreadablePages"][number]["reason"], string> = {
  not_found: "The live site has no page at this address.",
  no_answer: "Doxa could not read the live page.",
  unknown_design: "Doxa cannot read the design of this page.",
}

/** The address of a page. The site can be in a folder, such as `acme.com/docs`. */
export function sitePageUrl(siteUrl: string, href: string): string {
  return `${siteUrl.replace(/\/+$/, "")}${href}`
}
