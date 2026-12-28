import {
  parseDocsImportLink,
  parseDocsSiteLink,
  type DocsImportDto,
  type DocsImportSourceKind,
} from "@doxahq/contracts/docs-import"

export const IMPORT_LINK_PLACEHOLDER = "docs.acme.com or github.com/acme/docs"
export const SITE_LINK_PLACEHOLDER = "docs.acme.com"
export const REPOSITORY_LINK_PLACEHOLDER = "github.com/acme/docs"

/** The longest link that the API takes. */
const MAX_LINK_LENGTH = 500

function isImportLink(link: string): boolean {
  return importLinkKind(link) !== null
}

/**
 * What a link points to by its form alone. The API reads a link in the same
 * order: a GitHub link first, then the address of a docs site.
 */
export function importLinkKind(link: string): DocsImportSourceKind | null {
  if (link.trim().length > MAX_LINK_LENGTH) return null
  if (parseDocsImportLink(link)) return "repository"
  return parseDocsSiteLink(link) ? "site" : null
}

/** The message under the link field, or null when Doxa can read the link. */
export function importLinkError(link: string): string | null {
  if (link.trim() === "") return "Paste the address of your docs, or a GitHub link."
  return isImportLink(link)
    ? null
    : "This is not a docs address or a GitHub repository. Use a link such as docs.acme.com or github.com/acme/docs."
}

/** The message under the field for the address of the live docs, or null when it is one. */
export function siteLinkError(link: string): string | null {
  return parseDocsSiteLink(link) ? null : "This is not the address of a docs site. Use one such as docs.acme.com."
}

/** The docs of a `?repo=` link: a repository, or the address of a docs site. Null for any other value. */
export function importLinkFromSearch(search: string): string | null {
  const repo = new URLSearchParams(search).get("repo")
  return repo && isImportLink(repo) ? repo.trim() : null
}

/** The link that starts the same import again: the docs address, or the repository with its branch and folder. */
export function importLinkOf({
  repository,
  ref,
  path,
  sourceSiteUrl,
}: Pick<DocsImportDto, "repository" | "ref" | "path" | "sourceSiteUrl">): string {
  if (sourceSiteUrl) return sourceSiteUrl
  if (!ref) return repository
  return `https://github.com/${[repository, "tree", ref, path].filter(Boolean).join("/")}`
}
