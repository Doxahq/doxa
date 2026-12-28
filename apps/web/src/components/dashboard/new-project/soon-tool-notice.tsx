import { readyDocsImportToolNames, type DocsImportToolInfo } from "@doxahq/contracts/docs-import"
import { Bell, Check, Loader2 } from "lucide-react"

import { ImportToolMark } from "~/components/docs-import/import-tool-mark"
import { Button } from "~/components/ui/button"
import { importErrorView } from "~/lib/docs-import/import-model"
import { soonToolText } from "~/lib/docs-import/import-tools"
import type { useToolRequests } from "~/lib/docs-import/use-tool-requests"

/**
 * A tool that Doxa does not import yet, and the way to hear when it does. The
 * repository import reads the same tools as the site import, so it is no way
 * around.
 */
export function SoonToolNotice({
  tool,
  requests,
}: {
  tool: Extract<DocsImportToolInfo, { state: "soon" }>
  requests: ReturnType<typeof useToolRequests>
}) {
  const state = requests.stateOf(tool.tool)
  const error = requests.errorOf(tool.tool)
  return (
    <div role="status" className="flex flex-col gap-2.5 rounded-lg border border-border bg-card px-4 py-3.5">
      <p className="flex items-center gap-2.5 text-sm font-semibold text-foreground">
        <span aria-hidden="true" className="flex size-[26px] shrink-0 items-center justify-center rounded-md border border-border bg-surface-hover">
          <ImportToolMark tool={tool.tool} className="size-4 text-foreground" />
        </span>
        {soonToolText(tool)}
      </p>
      <p className="text-[13px] leading-5 text-muted-foreground">
        Doxa imports docs from {readyDocsImportToolNames()} today.
      </p>
      {state === "sent" ? (
        <p className="flex items-center gap-2 text-[13px] leading-5 text-muted-foreground">
          <Check aria-hidden="true" className="size-4 shrink-0 text-success" />
          Thanks. We will tell you when it is ready.
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={state === "sending"}
            onClick={() => requests.request(tool.tool)}
          >
            {state === "sending" ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Bell aria-hidden="true" />}
            Tell me when it is ready
          </Button>
          {error ? <p className="text-[13px] leading-5 text-destructive">{importErrorView(error).description}</p> : null}
        </div>
      )}
    </div>
  )
}
