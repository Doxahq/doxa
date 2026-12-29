import { queryOptions } from "@tanstack/react-query"
import type { ProjectDocsImportDto } from "@doxahq/contracts/docs-import"

import { ApiRequestError } from "~/lib/api-errors"
import { getImportPreview, getProjectImport, getStartedImport, lookupDocsImport } from "~/lib/docs-import-api"
import { importPollInterval } from "~/lib/docs-import/import-model"
import { readStartedImport } from "~/lib/docs-import/started-import"
import { dashboardQueryKeys } from "~/lib/queries/dashboard"

export const docsImportQueryKeys = {
  project: (projectId: string) => [...dashboardQueryKeys.project(projectId), "import"] as const,
  preview: (token: string) => ["docs-import-preview", token] as const,
  lookup: (link: string) => ["docs-import-lookup", link] as const,
}

/** A refusal is final. A network error or a server error can pass, so the poll goes on. */
export function isRefusal(error: unknown): boolean {
  return error instanceof ApiRequestError && error.status < 500 && error.status !== 429
}

/** A failed first import deletes its project, so its reason comes from the import itself. */
async function readProjectImport(projectId: string): Promise<ProjectDocsImportDto> {
  const importId = readStartedImport(projectId)
  try {
    const state = await getProjectImport(projectId)
    if (state.import || !importId) return state
  } catch (error) {
    if (!importId || !isRefusal(error)) throw error
  }
  const started = await getStartedImport(importId)
  return { import: started.status === "ready" ? null : started, adoption: null, latestSync: null, domainLocked: true }
}

/** The import of a project and its last "Sync again", polled while one of them or the comparison runs. */
export function projectImportQueryOptions(projectId: string) {
  return queryOptions({
    queryKey: docsImportQueryKeys.project(projectId),
    queryFn: () => readProjectImport(projectId),
    staleTime: 5_000,
    retry: false,
    refetchInterval: (query) =>
      isRefusal(query.state.error)
        ? false
        : importPollInterval([query.state.data?.import, query.state.data?.latestSync]),
  })
}

/** A public preview, polled until it is ready or failed, and until its comparison ends. */
export function importPreviewQueryOptions(token: string) {
  return queryOptions({
    queryKey: docsImportQueryKeys.preview(token),
    queryFn: () => getImportPreview(token),
    staleTime: 0,
    retry: (failures, error) => !isRefusal(error) && failures < 2,
    refetchInterval: (query) =>
      isRefusal(query.state.error) ? false : importPollInterval([query.state.data]),
  })
}

/**
 * What a pasted link points to. The query reads the abort signal, so a link
 * that the person changed cancels its request. A site does not change from
 * one minute to the next, so the answer stays for five minutes.
 */
export function importLookupQueryOptions(link: string) {
  return queryOptions({
    queryKey: docsImportQueryKeys.lookup(link),
    queryFn: ({ signal }) => lookupDocsImport(link, signal),
    staleTime: 5 * 60_000,
    retry: false,
  })
}
