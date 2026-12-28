const DOCS_REPOSITORY_NAMES = /^(docs?|documentation|gitbook|mintlify|docs?-site|mintlify-docs|gitbook-docs)$/i;

/** The name of a new project. A repository that is only called `docs` gets the name of its owner. */
export function projectNameFor(repository: string): string {
  const [owner = "", name = ""] = repository.split("/");
  return DOCS_REPOSITORY_NAMES.test(name) ? `${owner} docs` : name || "Docs";
}

/** The host of the docs, until the person renames the project. */
export function siteProjectName(row: { sourceSiteUrl: string | null; sourceRepository: string }): string {
  return row.sourceSiteUrl && URL.canParse(row.sourceSiteUrl) ? new URL(row.sourceSiteUrl).host : row.sourceRepository;
}
