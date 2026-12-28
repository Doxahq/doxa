import { useEffect, useState } from "react"
import type { DocsImportToolInfo } from "@doxahq/contracts/docs-import"

import { SITE_LINK_PLACEHOLDER } from "~/lib/docs-import/import-link"
import { importToolInfo } from "~/lib/docs-import/import-tools"
import type { ImportLookupState } from "~/lib/docs-import/use-import-lookup"

/**
 * The tool tile in use. A click picks one, and a found site picks its own
 * tool, so the choice is optional: a pasted address finds its tool by itself.
 */
export function useImportToolChoice(lookup: ImportLookupState) {
  const [tool, setTool] = useState<DocsImportToolInfo | null>(null)
  const foundTool = lookup.status === "found" && lookup.lookup.kind === "site" ? lookup.lookup.tool : null

  useEffect(() => {
    const found = foundTool ? importToolInfo(foundTool) : undefined
    if (found) setTool(found)
  }, [foundTool])

  return {
    tool,
    select: setTool,
    placeholder: tool?.state === "ready" ? tool.exampleAddress : SITE_LINK_PLACEHOLDER,
  }
}
