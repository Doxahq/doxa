import { useState } from "react"
import type { DocsImportChangeScope } from "@doxahq/contracts/docs-import"
import { Bot } from "lucide-react"

import { ConnectRepositoryDialog } from "~/components/dashboard/connect-repository-dialog"
import { AdoptDialog } from "~/components/dashboard/import/adopt-dialog"
import { Button } from "~/components/ui/button"
import { useProjectWorkspace } from "~/lib/dashboard/use-project-workspace"

/**
 * The button that lets Doxabot keep an imported site up to date, with its
 * dialog. Without a linked repository, the dialog sends the person to link
 * one first.
 */
export function AdoptButton({ projectId, size = "default" }: { projectId: string; size?: "default" | "sm" }) {
  const project = useProjectWorkspace(projectId).project
  const [adoptOpen, setAdoptOpen] = useState(false)
  const [connectOpen, setConnectOpen] = useState(false)
  return (
    <>
      <Button size={size} onClick={() => setAdoptOpen(true)}>
        <Bot aria-hidden="true" />
        Keep docs up to date
      </Button>
      <AdoptDialog
        projectId={projectId}
        mode={{
          kind: "adopt",
          hasRepository: Boolean(project?.githubRepositoryId),
          onConnectRepository: () => setConnectOpen(true),
        }}
        open={adoptOpen}
        onOpenChange={setAdoptOpen}
      />
      <ConnectRepositoryDialog projectId={projectId} open={connectOpen} onOpenChange={setConnectOpen} />
    </>
  )
}

/** Changes how much Doxabot may change on an adopted site. */
export function ChangeScopeButton({ projectId, scope }: { projectId: string; scope: DocsImportChangeScope }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        Change
      </Button>
      <AdoptDialog
        projectId={projectId}
        mode={{ kind: "change", scope }}
        open={open}
        onOpenChange={setOpen}
      />
    </>
  )
}
