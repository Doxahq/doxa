import { Link } from "@tanstack/react-router"

import { AdoptButton } from "~/components/dashboard/import/adopt-action"
import { ImportNotice } from "~/components/docs-import/import-notice"
import { Button } from "~/components/ui/button"
import { useProjectCapabilities } from "~/lib/dashboard/use-project-capabilities"

/** In place of a button that starts a generation, on an imported site that nobody adopted yet. */
export function DoxabotImportNotice({ projectId }: { projectId: string }) {
  const canRun = useProjectCapabilities(projectId).can("generation.run")
  return (
    <ImportNotice
      tone="info"
      title="Doxabot is off for imported docs"
      action={
        <>
          {canRun ? <AdoptButton projectId={projectId} size="sm" /> : null}
          <Button variant="outline" size="sm" asChild>
            <Link to="/dashboard/projects/$projectId/content" params={{ projectId }}>
              Edit content
            </Link>
          </Button>
        </>
      }
    >
      {canRun
        ? "Turn it on, and Doxabot keeps your imported pages up to date with your code. You review every change before it goes live."
        : "An owner or admin can turn it on, so that Doxabot keeps your imported pages up to date with your code."}
    </ImportNotice>
  )
}
