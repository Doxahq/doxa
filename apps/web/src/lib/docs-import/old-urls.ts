import { DOCS_IMPORT_LIMITS } from "@doxahq/contracts/docs-import"

const MAX_URL_LENGTH = 2_000

export interface ParsedOldUrls {
  urls: string[]
  /** Lines that are not a URL or a path. */
  ignoredCount: number
  /** Why the text cannot be used, or null. */
  error: string | null
}

/**
 * Reads the pasted old URLs: one URL or path on each line, or the XML of a
 * sitemap. Repeated URLs count once.
 */
export function parseOldUrls(text: string): ParsedOldUrls {
  const trimmed = text.trim()
  if (trimmed === "") return { urls: [], ignoredCount: 0, error: null }
  return trimmed.startsWith("<") ? parseSitemap(trimmed) : collectUrls(trimmed.split(/\s+/))
}

function parseSitemap(xml: string): ParsedOldUrls {
  const document = new DOMParser().parseFromString(xml, "text/xml")
  if (document.getElementsByTagName("parsererror").length > 0) {
    return failure("This sitemap is not complete. Copy the whole file, then paste it again.")
  }
  if (document.documentElement.localName === "sitemapindex") {
    return failure("This file lists other sitemaps. Open one of them, then paste its content.")
  }
  // An image sitemap has `<image:loc>` too. Only the `<loc>` of a `<url>` is a page.
  const pages = [...document.getElementsByTagNameNS("*", "loc")].filter(
    (element) => element.parentElement?.localName === "url",
  )
  if (pages.length === 0) return failure("This XML has no page URLs.")
  return collectUrls(pages.map((element) => element.textContent?.trim() ?? ""))
}

function collectUrls(values: readonly string[]): ParsedOldUrls {
  const urls = new Set<string>()
  let ignoredCount = 0
  for (const value of values) {
    if (isUrlOrPath(value)) urls.add(value)
    else ignoredCount += 1
  }
  if (urls.size > DOCS_IMPORT_LIMITS.maxExtraUrls) {
    return failure(`You can check ${DOCS_IMPORT_LIMITS.maxExtraUrls.toLocaleString("en-US")} more URLs at a time.`)
  }
  if (urls.size === 0) return { urls: [], ignoredCount, error: "Each line must be a URL or a path that starts with /." }
  return { urls: [...urls], ignoredCount, error: null }
}

function isUrlOrPath(value: string): boolean {
  if (value.length > MAX_URL_LENGTH) return false
  return value.startsWith("/") || (/^https?:\/\//i.test(value) && URL.canParse(value))
}

function failure(error: string): ParsedOldUrls {
  return { urls: [], ignoredCount: 0, error }
}
