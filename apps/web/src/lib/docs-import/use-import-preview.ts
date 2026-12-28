import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import type { ClaimDocsImportInput, CreateDocsImportPreviewInput } from "@doxahq/contracts/docs-import"

import { refreshProjectLists } from "~/lib/dashboard/use-project-import"
import { writeLastProjectId } from "~/lib/dashboard/last-project"
import { claimImportPreview, startImportPreview } from "~/lib/docs-import-api"
import { docsImportQueryKeys, importPreviewQueryOptions } from "~/lib/queries/docs-import"

/** Starts a public preview. Its state is in the cache when the preview page opens. */
export function useStartImportPreview() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateDocsImportPreviewInput) => startImportPreview(input),
    onSuccess: (started) => queryClient.setQueryData(docsImportQueryKeys.preview(started.token), started.import),
  })
}

/** A public preview, and "Keep this site". */
export function useImportPreview(token: string) {
  const queryClient = useQueryClient()
  return {
    query: useQuery(importPreviewQueryOptions(token)),
    claim: useMutation({
      mutationFn: async (input: ClaimDocsImportInput) => {
        const claimed = await claimImportPreview(token, input)
        if (!claimed.projectId) throw new Error("The site has no project yet. Try again.")
        return claimed.projectId
      },
      onSuccess: async (projectId) => {
        writeLastProjectId(projectId)
        await refreshProjectLists(queryClient)
      },
    }),
  }
}
