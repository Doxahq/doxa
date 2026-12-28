import { DOCS_IMPORT_TOOLS, type DocsImportToolInfo } from "@doxahq/contracts/docs-import"

import { ImportToolMark } from "~/components/docs-import/import-tool-mark"
import { cn } from "~/lib/utils"

/**
 * "Works with": one chip per docs tool, ready tools first. A click on a ready
 * tool shows its example address. A click on a tool that is not ready shows
 * when it comes, and the way to hear about it.
 */
export function ImportToolChips({
  selected,
  onSelect,
}: {
  selected: DocsImportToolInfo | null
  onSelect: (tool: DocsImportToolInfo) => void
}) {
  return (
    <div className="flex flex-col gap-2">
      <p id="import-tools-label" className="font-mono text-[10.5px] font-medium tracking-[0.16em] text-label uppercase">
        Works with
      </p>
      <div role="group" aria-labelledby="import-tools-label" className="flex flex-wrap gap-1.5">
        {DOCS_IMPORT_TOOLS.map((info) => {
          const isSelected = selected?.tool === info.tool
          const isReady = info.state === "ready"
          return (
            <button
              key={info.tool}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onSelect(info)}
              className={cn(
                "inline-flex h-8 items-center gap-[7px] rounded-md border pr-2.5 pl-1.5 text-[13px] font-medium whitespace-nowrap transition-colors",
                isSelected ? "border-primary bg-primary-wash" : "border-border bg-card hover:border-border-strong hover:bg-surface-hover",
                isReady ? "text-body" : "text-muted-foreground",
              )}
            >
              <ImportToolMark tool={info.tool} className={cn("size-4 text-foreground", !isReady && "opacity-60")} />
              {info.name}
              {isReady ? null : (
                <span className="font-mono text-[9.5px] tracking-[0.12em] text-label uppercase">Soon</span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
