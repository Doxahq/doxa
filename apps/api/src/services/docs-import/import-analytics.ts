import type { ProductEventProperties } from "@doxahq/analytics";
import type { DocsImportErrorCode, DocsImportUrlCheck } from "@doxahq/contracts/docs-import";
import type { Env } from "../../env";
import type { DocsImportRow } from "../../repositories/docs-imports";
import { productAnalyticsOf } from "../analytics/product-analytics";
import type { ProjectCreationVia } from "../project-analytics";

/**
 * Import events. The distinct ID of a server event is always a Doxa user ID,
 * so nothing is recorded for a visitor without an account. Never a repository
 * name, a path or page text.
 */
export function captureImportStarted(env: Env, row: DocsImportRow): void {
  if (!row.userId || row.kind === "preview") return;
  productAnalyticsOf(env).capture({
    name: "import_started",
    distinctId: row.userId,
    properties: { kind: row.kind, via: importVia(row) },
    groups: projectGroup(row.projectId),
  });
}

export function captureImportFinished(
  env: Env,
  row: DocsImportRow,
  outcome: {
    projectId: string | null;
    tool?: "gitbook" | "mintlify";
    pageCount?: number;
    errorCode?: DocsImportErrorCode;
    now: Date;
  },
): void {
  if (!row.userId || row.kind === "preview") return;
  productAnalyticsOf(env).capture({
    name: "import_finished",
    distinctId: row.userId,
    properties: {
      kind: row.kind,
      via: importVia(row),
      result: outcome.errorCode ? "failed" : "ready",
      duration_s: Math.max(0, Math.round((outcome.now.getTime() - row.createdAt.getTime()) / 1000)),
      ...(outcome.tool ? { tool: outcome.tool } : {}),
      ...(outcome.pageCount === undefined ? {} : { page_count_band: pageCountBandOf(outcome.pageCount) }),
      ...(outcome.errorCode ? { error_code: outcome.errorCode } : {}),
    },
    groups: projectGroup(outcome.projectId),
  });
}

export function captureImportClaimed(env: Env, input: { userId: string; projectId: string; row: DocsImportRow }): void {
  const { sourceTool, entryPoint } = input.row;
  productAnalyticsOf(env).capture({
    name: "import_claimed",
    distinctId: input.userId,
    properties: {
      ...(sourceTool ? { tool: sourceTool } : {}),
      ...(entryPoint ? { entry_point: entryPoint } : {}),
    },
    groups: projectGroup(input.projectId),
  });
}

export function captureUrlCheckFinished(
  env: Env,
  input: { userId: string | null; projectId: string; urlCheck: DocsImportUrlCheck },
): void {
  if (!input.userId) return;
  productAnalyticsOf(env).capture({
    name: "import_url_check_finished",
    distinctId: input.userId,
    properties: { missing_count_band: missingCountBandOf(input.urlCheck.missingCount) },
    groups: projectGroup(input.projectId),
  });
}

/** The surface that asked for a signed-in import. */
export function importVia(row: Pick<DocsImportRow, "entryPoint">): ProjectCreationVia {
  return row.entryPoint === "mcp" ? "mcp" : "web";
}

function projectGroup(projectId: string | null): { project: string } | undefined {
  return projectId ? { project: projectId } : undefined;
}

function pageCountBandOf(count: number): ProductEventProperties<"import_finished">["page_count_band"] {
  if (count <= 10) return "1-10";
  return count <= 50 ? "11-50" : "51+";
}

function missingCountBandOf(count: number): ProductEventProperties<"import_url_check_finished">["missing_count_band"] {
  if (count === 0) return "0";
  return count <= 10 ? "1-10" : "11+";
}
