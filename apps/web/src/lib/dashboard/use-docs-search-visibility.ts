import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { DocsSearchVisibility } from "@doxahq/contracts/docs-visibility"

import { updateDocsSearchVisibility } from "~/lib/docs-search-visibility-api"
import { getErrorMessage } from "~/lib/errors"
import { docsSearchVisibilityQueryKey, docsSearchVisibilityQueryOptions } from "~/lib/queries/docs-search-visibility"

/**
 * The search engine switch of the site's `doxa.page` hostname. It changes at
 * once and rolls back when the save fails.
 */
export function useDocsSearchVisibility(projectId: string) {
  const queryClient = useQueryClient()
  const queryKey = docsSearchVisibilityQueryKey(projectId)
  const query = useQuery(docsSearchVisibilityQueryOptions(projectId))
  const update = useMutation({
    mutationFn: (hiddenFromSearchEngines: boolean) =>
      updateDocsSearchVisibility(projectId, { hiddenFromSearchEngines }),
    onMutate: async (hiddenFromSearchEngines) => {
      await queryClient.cancelQueries({ queryKey })
      const previous = queryClient.getQueryData<DocsSearchVisibility>(queryKey)
      if (previous) queryClient.setQueryData(queryKey, { ...previous, hiddenFromSearchEngines })
      return { previous }
    },
    onError: (_error, _hidden, context) => {
      if (context?.previous) queryClient.setQueryData(queryKey, context.previous)
    },
    onSuccess: (visibility) => queryClient.setQueryData(queryKey, visibility),
  })

  return {
    visibility: query.data ?? null,
    loadError: query.error ? getErrorMessage(query.error, "The search engine setting could not be loaded.") : null,
    setHidden: (hidden: boolean) => update.mutate(hidden),
    isSaving: update.isPending,
    saveError: update.error ? getErrorMessage(update.error, "The search engine setting could not be saved.") : null,
  }
}
