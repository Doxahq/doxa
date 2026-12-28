import {
  docsImportComparisonSchema,
  docsImportErrorCodeSchema,
  docsImportReportSchema,
  docsImportUrlCheckSchema,
  type DocsImportComparison,
  type DocsImportDto,
  type DocsImportUrlCheck,
} from "@doxahq/contracts/docs-import";
import type { Env } from "../../env";
import type { DocsImportRecord } from "../../repositories/docs-imports";
import { createGenerationPreviewUrl } from "../../utils/docs-url";
import { withPreferredDocsUrl } from "../../utils/project-docs-urls";
import { COMPARISON_STOPPED_MS } from "./import-timing";

/** An import as the API shows it. */
export async function toDocsImportDto(env: Env, row: DocsImportRecord): Promise<DocsImportDto> {
  const code = docsImportErrorCodeSchema.safeParse(row.errorCode);
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    sourceKind: row.sourceKind,
    repository: row.sourceRepository,
    ref: row.sourceRef,
    path: row.sourcePath,
    commit: row.sourceCommit,
    // The project of a preview is not the visitor's before the claim.
    projectId: row.kind === "preview" ? null : row.projectId,
    siteUrl: await siteUrl(env, row),
    sourceSiteUrl: row.sourceSiteUrl,
    report: docsImportReportSchema.safeParse(row.report).data ?? null,
    urlCheck: storedUrlCheck(row.urlCheck),
    comparison: storedComparison(row.comparison),
    error: row.errorCode ? { code: code.data ?? "import_failed", message: row.errorMessage ?? "" } : null,
    createdAt: row.createdAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
    expiresAt: row.expiresAt?.toISOString() ?? null,
  };
}

export function storedUrlCheck(value: unknown): DocsImportUrlCheck | null {
  return docsImportUrlCheckSchema.safeParse(value).data ?? null;
}

/** A comparison without news for some minutes lost its process, so it reads as failed. */
function storedComparison(value: unknown): DocsImportComparison | null {
  const comparison = docsImportComparisonSchema.safeParse(value).data ?? null;
  if (comparison?.status !== "running" || Date.now() - Date.parse(comparison.updatedAt) < COMPARISON_STOPPED_MS) return comparison;
  return { ...comparison, status: "failed", finishedAt: comparison.updatedAt, message: "The comparison stopped before its end. Start it again." };
}

async function siteUrl(env: Env, row: DocsImportRecord): Promise<string | null> {
  if (row.status !== "ready" || !row.projectId || !row.projectSlug) return null;
  if (row.kind !== "preview") {
    return (await withPreferredDocsUrl({ id: row.projectId, slug: row.projectSlug }, env)).docsUrl;
  }
  return row.versionId
    ? createGenerationPreviewUrl({ projectSlug: row.projectSlug, docsVersionId: row.versionId }, env)
    : null;
}
