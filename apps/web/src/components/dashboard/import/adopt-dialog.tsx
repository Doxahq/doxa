import { useState } from "react"
import { useNavigate } from "@tanstack/react-router"
import type { DocsImportChangeScope } from "@doxahq/contracts/docs-import"
import { AlertCircle, Github, Loader2 } from "lucide-react"

import { ChoiceOption } from "~/components/dashboard/choice-option"
import { Alert, AlertDescription } from "~/components/ui/alert"
import { Button } from "~/components/ui/button"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog"
import { PRO_GATE_GENERATION } from "~/lib/dashboard/ai-access"
import { useProGate } from "~/lib/dashboard/pro-trial-dialog"
import { useProjectAiAccess } from "~/lib/dashboard/use-ai-access"
import { useImportAdoption } from "~/lib/dashboard/use-import-adoption"
import { ADOPT_OPTIONS, RECOMMENDED_ADOPT_SCOPE } from "~/lib/docs-import/adopt-options"
import { getErrorMessage } from "~/lib/errors"

/**
 * `adopt`: the first choice, which makes Doxa the source of the docs and
 * starts the first Doxabot run. `change`: a later change of the choice.
 */
export type AdoptDialogMode =
  | {
      kind: "adopt"
      hasRepository: boolean
      /** Opens the repository picker. Doxabot reads code, so a site without a repository links one first. */
      onConnectRepository: () => void
    }
  | { kind: "change"; scope: DocsImportChangeScope }

const COPY = {
  adopt: {
    description: "Doxabot reads your code and suggests edits to your imported pages. Nothing goes live until you review it.",
    note: "You can change this later. From now on, these docs no longer sync from your old site. The run uses AI credits from your plan.",
    confirm: "Start first run",
    pending: "Starting…",
  },
  change: {
    description: "Your choice applies to the next Doxabot run. Nothing goes live until you review it.",
    note: null,
    confirm: "Save",
    pending: "Saving…",
  },
} as const

export function AdoptDialog({
  projectId,
  mode,
  open,
  onOpenChange,
}: {
  projectId: string
  mode: AdoptDialogMode
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const adoption = useImportAdoption(projectId)
  const mutation = mode.kind === "adopt" ? adoption.adopt : adoption.changeScope

  function handleOpenChange(nextOpen: boolean): void {
    if (!nextOpen && mutation.isPending) return
    if (!nextOpen) mutation.reset()
    onOpenChange(nextOpen)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="overscroll-contain shadow-none">
        <AdoptDialogContent
          key={open ? "open" : "closed"}
          projectId={projectId}
          mode={mode}
          adoption={adoption}
          onClose={() => handleOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  )
}

function AdoptDialogContent({
  projectId,
  mode,
  adoption,
  onClose,
}: {
  projectId: string
  mode: AdoptDialogMode
  adoption: ReturnType<typeof useImportAdoption>
  onClose: () => void
}) {
  const navigate = useNavigate()
  const proGate = useProGate(useProjectAiAccess(projectId))
  const [scope, setScope] = useState<DocsImportChangeScope>(mode.kind === "change" ? mode.scope : RECOMMENDED_ADOPT_SCOPE)
  const mutation = mode.kind === "adopt" ? adoption.adopt : adoption.changeScope
  const copy = COPY[mode.kind]
  const needsRepository = mode.kind === "adopt" && !mode.hasRepository

  async function confirm(): Promise<void> {
    if (mode.kind === "change") {
      await adoption.changeScope.mutateAsync(scope)
      onClose()
      return
    }
    // Every Doxabot run uses AI credits: on Free the click opens the trial offer instead.
    if (proGate(PRO_GATE_GENERATION)) return
    const { jobId } = await adoption.adopt.mutateAsync(scope)
    onClose()
    await navigate({
      to: "/dashboard/projects/$projectId/generations/$generationId",
      params: { projectId, generationId: jobId },
    })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="text-balance">How much can Doxabot change?</DialogTitle>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <DialogDescription className="text-pretty">{copy.description}</DialogDescription>
        <div role="radiogroup" aria-label="How much Doxabot can change" className="flex flex-col gap-2">
          {ADOPT_OPTIONS.map((option) => (
            <ChoiceOption
              key={option.scope}
              title={option.name}
              description={option.description}
              recommended={option.scope === RECOMMENDED_ADOPT_SCOPE}
              selected={scope === option.scope}
              disabled={mutation.isPending}
              onSelect={() => setScope(option.scope)}
            />
          ))}
        </div>
        {copy.note ? <p className="text-[13px] text-pretty text-muted-foreground">{copy.note}</p> : null}
        {needsRepository ? (
          <p className="bg-primary-wash px-3 py-2.5 text-[13px] text-pretty text-foreground">
            <span className="font-medium">Connect your code repository first.</span>{" "}
            <span className="text-muted-foreground">Doxabot reads your code to keep these docs up to date.</span>
          </p>
        ) : null}
        {mutation.error ? (
          <Alert variant="destructive">
            <AlertCircle aria-hidden="true" />
            <AlertDescription>{getErrorMessage(mutation.error, "Doxa could not save your choice. Try again.")}</AlertDescription>
          </Alert>
        ) : null}
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={mutation.isPending}>
          Cancel
        </Button>
        {mode.kind === "adopt" && !mode.hasRepository ? (
          <Button
            type="button"
            onClick={() => {
              onClose()
              mode.onConnectRepository()
            }}
          >
            <Github aria-hidden="true" />
            Connect repository
          </Button>
        ) : (
          <Button type="button" onClick={() => void confirm().catch(() => undefined)} disabled={mutation.isPending}>
            {mutation.isPending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            {mutation.isPending ? copy.pending : copy.confirm}
          </Button>
        )}
      </DialogFooter>
    </>
  )
}
