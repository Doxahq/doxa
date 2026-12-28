import { useState } from "react"
import { useMutation } from "@tanstack/react-query"
import type { DocsImportSoonTool } from "@doxahq/contracts/docs-import"

import { requestDocsImportTool } from "~/lib/docs-import-api"

export type ToolRequestState = "open" | "sending" | "sent"

/**
 * "Tell me when it is ready" for the tools that Doxa does not import yet. A
 * tool that the person asked for stays asked, so a second click sends nothing.
 */
export function useToolRequests() {
  const [sent, setSent] = useState<ReadonlySet<DocsImportSoonTool>>(() => new Set())
  const mutation = useMutation({
    mutationFn: (tool: DocsImportSoonTool) => requestDocsImportTool(tool),
    onSuccess: (_result, tool) => setSent((previous) => new Set(previous).add(tool)),
  })

  return {
    stateOf: (tool: DocsImportSoonTool): ToolRequestState =>
      sent.has(tool) ? "sent" : mutation.isPending && mutation.variables === tool ? "sending" : "open",
    errorOf: (tool: DocsImportSoonTool): Error | null => (mutation.variables === tool ? mutation.error : null),
    request: (tool: DocsImportSoonTool) => {
      if (sent.has(tool) || mutation.isPending) return
      mutation.mutate(tool)
    },
  }
}
