import { DOCS_IMPORT_LIMITS } from "@doxahq/contracts/docs-import";
import type { NewDocsImport } from "../../repositories/docs-imports";
import { DocsImportError } from "./errors";
import type { ImportSource } from "./import-source";
import { projectNameFor } from "./project-name";

type SourceColumns = Pick<NewDocsImport, "sourceKind" | "sourceRepository" | "sourceRef" | "sourcePath" | "sourceSiteUrl" | "sourceTool">;

/** The columns of an import row that name its source. */
export function sourceColumns(source: ImportSource): SourceColumns {
  if (source.kind === "repository") {
    return {
      sourceKind: "repository",
      sourceRepository: source.repository.toLowerCase(),
      sourceRef: source.ref,
      sourcePath: source.path,
      sourceSiteUrl: null,
      sourceTool: null,
    };
  }
  return {
    sourceKind: "site",
    sourceRepository: source.key,
    sourceRef: null,
    sourcePath: null,
    sourceSiteUrl: source.siteUrl,
    sourceTool: source.tool,
  };
}

/** The name of a new project: the name that the docs give themselves, else one from the source. */
export function projectNameOf(source: ImportSource): string {
  if (source.kind === "repository") return projectNameFor(source.repository);
  return source.siteName?.trim().slice(0, 120) || new URL(source.siteUrl).host;
}

/**
 * Stops an import of a site that has more pages than it may read, before a
 * project exists. The page list can be incomplete, so the reader checks again.
 */
export function assertSiteSize(source: ImportSource, maxPages: number = DOCS_IMPORT_LIMITS.maxSitePages): void {
  if (source.kind === "site" && source.pageCount !== null && source.pageCount > maxPages) {
    throw new DocsImportError(
      "site_too_large",
      `This site has ${source.pageCount.toLocaleString("en-US")} pages. Doxa reads at most ${maxPages.toLocaleString("en-US")} pages from a live site.`,
    );
  }
}
