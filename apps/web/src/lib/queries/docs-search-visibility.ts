import { queryOptions } from "@tanstack/react-query"

import { getDocsSearchVisibility } from "~/lib/docs-search-visibility-api"
import { dashboardQueryKeys } from "~/lib/queries/dashboard"

export const docsSearchVisibilityQueryKey = (projectId: string) =>
  [...dashboardQueryKeys.project(projectId), "search-visibility"] as const

export function docsSearchVisibilityQueryOptions(projectId: string) {
  return queryOptions({
    queryKey: docsSearchVisibilityQueryKey(projectId),
    queryFn: () => getDocsSearchVisibility(projectId),
    staleTime: 60_000,
  })
}
