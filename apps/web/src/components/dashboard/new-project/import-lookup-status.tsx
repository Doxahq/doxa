import { CircleAlert, CircleCheck, Loader2 } from "lucide-react"

import { importErrorView } from "~/lib/docs-import/import-model"
import { lookupSummary } from "~/lib/docs-import/import-tools"
import type { ImportLookupState } from "~/lib/docs-import/use-import-lookup"

/** What the pasted link points to, under the field. It says nothing until a lookup starts. */
export function ImportLookupStatus({ state }: { state: ImportLookupState }) {
  if (state.status === "idle") return null
  if (state.status === "loading") {
    return (
      <span className="flex items-center gap-2">
        <Loader2 aria-hidden="true" className="size-3.5 shrink-0 animate-spin" />
        Looking for your docs…
      </span>
    )
  }
  if (state.status === "found") {
    return (
      <span className="flex items-start gap-2 text-body">
        <CircleCheck aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-success" />
        <span className="min-w-0 break-words">{lookupSummary(state.lookup)}</span>
      </span>
    )
  }
  const view = importErrorView(state.error)
  return (
    <span className="flex items-start gap-2">
      <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-warning" />
      <span className="min-w-0 break-words">
        <span className="font-medium text-foreground">{view.title}.</span> {view.description}
      </span>
    </span>
  )
}
