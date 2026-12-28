import { Link } from "@tanstack/react-router"

import { ImportNotice } from "~/components/docs-import/import-notice"
import { Button } from "~/components/ui/button"

/** In place of a button that starts a generation, on a site that an import made. */
export function DoxabotImportNotice({ projectId }: { projectId: string }) {
  return (
    <ImportNotice
      tone="info"
      title="Doxabot does not work on an imported site yet"
      action={
        <Button variant="outline" size="sm" asChild>
          <Link to="/dashboard/projects/$projectId/content" params={{ projectId }}>
            Edit content
          </Link>
        </Button>
      }
    >
      It would rewrite the pages that you imported. You can edit them in the editor, or let your own agent edit them
      through MCP.
    </ImportNotice>
  )
}
