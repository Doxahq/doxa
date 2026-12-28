import type { DocsImportToolInfo } from "@doxahq/contracts/docs-import"
import { Book } from "lucide-react"

import { IMPORT_TOOL_BRANDS } from "~/lib/docs-import/import-tool-brands"
import { cn } from "~/lib/utils"

/**
 * The mark of a docs tool, for the dashboard dialog and the `/import` page.
 * The name stands beside it, so it is hidden from screen readers. A mark
 * without a brand color, and the book of a tool without a logo, take the text
 * color.
 */
export function ImportToolMark({ tool, className }: { tool: DocsImportToolInfo["tool"]; className?: string }) {
  const brand = IMPORT_TOOL_BRANDS[tool]
  if (!brand) return <Book aria-hidden="true" strokeWidth={1.75} className={cn("shrink-0", className)} />
  return (
    <svg aria-hidden="true" viewBox={brand.viewBox ?? "0 0 24 24"} fill={brand.color ?? "currentColor"} className={cn("shrink-0", className)}>
      <path d={brand.path} />
    </svg>
  )
}
