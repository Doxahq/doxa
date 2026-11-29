import { useMutation, useQueryClient } from "@tanstack/react-query"

import { updateDocsChatSettings } from "~/lib/docs-chat-api"
import { docsChatQueryKeys } from "~/lib/queries/docs-chat"

/** Saves the project's monthly chat cap, then refreshes the AI assistant page's overview. */
export function useDocsChatCap(projectId: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (monthlyCreditCap: number) => updateDocsChatSettings(projectId, { monthlyCreditCap }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: docsChatQueryKeys.overview(projectId), exact: true }),
  })
}
