import { useEffect, useRef } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { CreateDocsImportInput, ProjectDocsImportDto } from "@doxahq/contracts/docs-import"

import { writeLastProjectId } from "~/lib/dashboard/last-project"
import {
  acceptMissingImportUrls,
  checkProjectImportUrls,
  compareProjectImport,
  startProjectImport,
  syncProjectImport,
} from "~/lib/docs-import-api"
import { isImportRunning } from "~/lib/docs-import/import-model"
import { writeStartedImport } from "~/lib/docs-import/started-import"
import { dashboardQueryKeys } from "~/lib/queries/dashboard"
import { docsImportQueryKeys, projectImportQueryOptions } from "~/lib/queries/docs-import"
import { teamQueryKeys } from "~/lib/queries/teams"

/** Starts an import that creates a project. Resolves with the project's ID. */
export function useStartProjectImport() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: CreateDocsImportInput) => {
      const started = await startProjectImport(input)
      if (!started.projectId) throw new Error("The import did not create a project.")
      return { projectId: started.projectId, import: started }
    },
    onSuccess: async (started) => {
      writeLastProjectId(started.projectId)
      writeStartedImport(started.projectId, started.import.id)
      const state: ProjectDocsImportDto = { import: started.import, adoption: null, latestSync: null, domainLocked: true }
      queryClient.setQueryData(docsImportQueryKeys.project(started.projectId), state)
      await refreshProjectLists(queryClient)
    },
  })
}

/** A new project changes the project list, and the team's list and count. */
export async function refreshProjectLists(queryClient: ReturnType<typeof useQueryClient>): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: dashboardQueryKeys.projects() }),
    queryClient.invalidateQueries({ queryKey: dashboardQueryKeys.summary() }),
    queryClient.invalidateQueries({ queryKey: teamQueryKeys.all }),
  ])
}

/** The import of a project, its URL check, its comparison with the live docs and its syncs. */
export function useProjectImport(projectId: string) {
  const queryClient = useQueryClient()
  const query = useQuery(projectImportQueryOptions(projectId))
  const refresh = () => queryClient.invalidateQueries({ queryKey: docsImportQueryKeys.project(projectId) })

  const isRunning = isImportRunning(query.data?.import) || isImportRunning(query.data?.latestSync)
  const wasRunning = useRef(false)
  useEffect(() => {
    // The import published the site, so the pages, the domains and the project changed.
    if (wasRunning.current && !isRunning) {
      void queryClient.invalidateQueries({ queryKey: dashboardQueryKeys.project(projectId) })
      void queryClient.invalidateQueries({ queryKey: dashboardQueryKeys.summary() })
    }
    wasRunning.current = isRunning
  }, [isRunning, projectId, queryClient])

  return {
    query,
    isRunning,
    sync: useMutation({ mutationFn: () => syncProjectImport(projectId), onSettled: refresh }),
    checkUrls: useMutation({
      mutationFn: (urls: string[]) => checkProjectImportUrls(projectId, { urls }),
      onSettled: refresh,
    }),
    /** Takes the address of the live docs. Without one, it uses the last address. */
    compare: useMutation({
      mutationFn: (siteUrl?: string) => compareProjectImport(projectId, siteUrl ? { siteUrl } : {}),
      onSettled: refresh,
    }),
    acceptMissing: useMutation({ mutationFn: () => acceptMissingImportUrls(projectId), onSettled: refresh }),
  }
}
