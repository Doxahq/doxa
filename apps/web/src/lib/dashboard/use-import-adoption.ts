import { useMutation, useQueryClient } from "@tanstack/react-query"
import type { DocsImportChangeScope } from "@doxahq/contracts/docs-import"

import { adoptProjectImport, updateImportChangeScope } from "~/lib/docs-import-api"
import { dashboardQueryKeys } from "~/lib/queries/dashboard"
import { docsImportQueryKeys } from "~/lib/queries/docs-import"

/**
 * Adopt mode of an imported site: `adopt` makes Doxa the source of the docs
 * and starts the first Doxabot run (it resolves with the run's ID),
 * `changeScope` changes how much Doxabot may change later.
 */
export function useImportAdoption(projectId: string) {
  const queryClient = useQueryClient()
  // The adoption opens Doxabot, its settings and the generations of the project.
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: docsImportQueryKeys.project(projectId) }),
      queryClient.invalidateQueries({ queryKey: dashboardQueryKeys.doxabot(projectId) }),
      queryClient.invalidateQueries({ queryKey: dashboardQueryKeys.generations(projectId) }),
    ])

  return {
    adopt: useMutation({
      mutationFn: (changeScope: DocsImportChangeScope) => adoptProjectImport(projectId, { changeScope }),
      onSettled: refresh,
    }),
    changeScope: useMutation({
      mutationFn: (changeScope: DocsImportChangeScope) => updateImportChangeScope(projectId, { changeScope }),
      onSettled: refresh,
    }),
  }
}
