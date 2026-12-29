import { Link } from "@tanstack/react-router"
import type { DocsImportAdoptionDto } from "@doxahq/contracts/docs-import"

import { AdoptButton, ChangeScopeButton } from "~/components/dashboard/import/adopt-action"
import { ImportNotice } from "~/components/docs-import/import-notice"
import { Button } from "~/components/ui/button"
import { adoptOptionName } from "~/lib/docs-import/adopt-options"

/**
 * Adopt mode on the Import page: the offer to let Doxabot keep the imported
 * docs up to date, or, once adopted, how much it may change.
 */
export function AdoptionSection({
  projectId,
  adoption,
  canRun,
}: {
  projectId: string
  adoption: DocsImportAdoptionDto | null
  /** Owners and admins start Doxabot runs, so they adopt and change the scope. */
  canRun: boolean
}) {
  if (!adoption) {
    if (!canRun) return null
    return (
      <ImportNotice tone="info" title="Keep these docs up to date" action={<AdoptButton projectId={projectId} size="sm" />}>
        Doxabot reads your code and edits only what it makes wrong. You review every change before it goes live, and
        your URLs stay the same.
      </ImportNotice>
    )
  }

  return (
    <ImportNotice
      tone="success"
      title="Doxabot keeps these docs up to date"
      action={
        <>
          {canRun ? <ChangeScopeButton projectId={projectId} scope={adoption.changeScope} /> : null}
          {adoption.firstRunPublished ? null : (
            <Button variant="outline" size="sm" asChild>
              <Link to="/dashboard/projects/$projectId/generations" params={{ projectId }}>
                Open generations
              </Link>
            </Button>
          )}
        </>
      }
    >
      {`Your choice: ${adoptOptionName(adoption.changeScope)}. `}
      {adoption.firstRunPublished
        ? "The docs no longer sync from the old site."
        : "The first run waits for your review in Generations. Until you publish it, pull request previews stay off."}
    </ImportNotice>
  )
}
