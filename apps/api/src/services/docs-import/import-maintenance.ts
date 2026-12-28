import { DOCS_IMPORT_PREVIEW_OWNER_ID } from "@doxahq/contracts/docs-import";
import type { Env } from "../../env";
import { toSafeErrorLog } from "../../http/error-log";
import { DocsImportsRepository } from "../../repositories/docs-imports";
import { deleteProject } from "../project-deletion";
import { startImportRun } from "./import-run";
import { PREVIEW_ROW_RETENTION_MS } from "./import-timing";
import { startSiteComparison } from "./site-comparison-run";

const RESTARTS_PER_TICK = 10;
const DELETIONS_PER_TICK = 20;

/**
 * The cron step of docs imports: starts stopped imports and comparisons, and removes
 * previews that nobody kept. An import runs in `defer`, so a long one does
 * not hold back the cron heartbeat.
 */
export async function runDocsImportMaintenance(env: Env, defer: (work: Promise<unknown>) => void): Promise<void> {
  const imports = new DocsImportsRepository(env);
  const now = new Date();
  for (const id of await imports.listInterrupted(now, RESTARTS_PER_TICK)) defer(startImportRun(env, id));
  for (const id of await imports.listWaitingComparisons(now, RESTARTS_PER_TICK)) defer(startSiteComparison(env, id));

  for (const projectId of await imports.listExpiredPreviewProjects(now, DELETIONS_PER_TICK)) {
    try {
      // First, because the delete would take the rows with it.
      await imports.detachPreviews(projectId);
      await deleteProject(env, { userId: DOCS_IMPORT_PREVIEW_OWNER_ID, projectId });
    } catch (error) {
      console.error("An expired import preview was not deleted.", toSafeErrorLog(error));
    }
  }
  await imports.deletePreviewsBefore(new Date(now.getTime() - PREVIEW_ROW_RETENTION_MS));
}
