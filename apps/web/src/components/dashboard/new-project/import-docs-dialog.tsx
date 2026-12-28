import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react"
import { useNavigate } from "@tanstack/react-router"
import type { DocsImportLookupDto } from "@doxahq/contracts/docs-import"
import { FileInput, Github, Loader2 } from "lucide-react"

import { ImportAddressField } from "~/components/dashboard/new-project/import-address-field"
import { ImportLookupStatus } from "~/components/dashboard/new-project/import-lookup-status"
import { ImportRepositoryChoices } from "~/components/dashboard/new-project/import-repository-choices"
import { ImportToolChips } from "~/components/dashboard/new-project/import-tool-chips"
import { SoonToolNotice } from "~/components/dashboard/new-project/soon-tool-notice"
import { ImportNotice } from "~/components/docs-import/import-notice"
import { OwnershipCheck, ownershipMissingId } from "~/components/docs-import/ownership-check"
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
import { Input } from "~/components/ui/input"
import { Label } from "~/components/ui/label"
import { useStartProjectImport } from "~/lib/dashboard/use-project-import"
import { importLinkError, importLinkKind, REPOSITORY_LINK_PLACEHOLDER } from "~/lib/docs-import/import-link"
import { countOf, importErrorView } from "~/lib/docs-import/import-model"
import { sitePasteHint } from "~/lib/docs-import/import-tools"
import { clearPendingImport, readPendingImport, writePendingImport } from "~/lib/docs-import/pending-import"
import { lookupAllowsImport, useImportLookup } from "~/lib/docs-import/use-import-lookup"
import { useImportToolChoice } from "~/lib/docs-import/use-import-tool-choice"
import { useToolRequests } from "~/lib/docs-import/use-tool-requests"
import { getApiUrl } from "~/lib/platform-api"

/**
 * Imports docs into a new project, from the address of the published docs or
 * from their GitHub repository.
 * After the GitHub App install, GitHub returns to `/dashboard`, which opens
 * this dialog again with what the person typed (`pending-import.ts`).
 *
 * `teamId` owns the new project (null: personal).
 */
export function ImportDocsDialog({
  open,
  teamId,
  onOpenChange,
}: {
  open: boolean
  teamId: string | null
  onOpenChange: (open: boolean) => void
}) {
  const [isBusy, setIsBusy] = useState(false)

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen && isBusy) return
    onOpenChange(nextOpen)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] max-w-[580px] flex-col overscroll-contain shadow-none">
        <ImportDocsForm teamId={teamId} onBusyChange={setIsBusy} onClose={() => handleOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

/** `site`: the address of the published docs, with the tool chips. `repository`: a GitHub link, with the connected repositories. */
type ImportMode = "site" | "repository"

const MODE_TEXT = {
  site: {
    title: "Import existing docs",
    description: "Paste the address of your published docs. Doxa copies every page, image and URL into a new project.",
    label: "Docs address",
    switchTo: "Docs on GitHub? Import the repository",
  },
  repository: {
    title: "Import from a GitHub repository",
    description: "Paste the link of the repository that holds your GitBook or Mintlify docs.",
    label: "GitHub repository",
    switchTo: "Docs online? Paste their address instead",
  },
} as const satisfies Record<ImportMode, { title: string; description: string; label: string; switchTo: string }>

const LINK_ID = "import-link"
const NAME_ID = "import-name"
const OWNERSHIP_ID = "import-ownership"
/** The longest project name that the API takes. */
const MAX_NAME_LENGTH = 120

/** What the person typed before the GitHub App install. */
function readTypedImport(): { link: string; name: string } {
  const pending = readPendingImport()
  return pending?.kind === "new" ? pending : { link: "", name: "" }
}

/** The site that the lookup found, when the link is the address of a site. */
function foundSite(lookup: ReturnType<typeof useImportLookup>["state"]): Extract<DocsImportLookupDto, { kind: "site" }> | null {
  return lookup.status === "found" && lookup.lookup.kind === "site" ? lookup.lookup : null
}

/**
 * One field first. Once Doxa found the docs, the project name (from the docs
 * settings) and, for a site, the ownership box appear under it, and the
 * button names the page count.
 */
function ImportDocsForm({
  teamId,
  onBusyChange,
  onClose,
}: {
  teamId: string | null
  onBusyChange: (busy: boolean) => void
  onClose: () => void
}) {
  const navigate = useNavigate()
  const start = useStartProjectImport()
  const [typed] = useState(readTypedImport)
  const [mode, setMode] = useState<ImportMode>(() => (importLinkKind(typed.link) === "repository" ? "repository" : "site"))
  const [link, setLink] = useState(typed.link)
  // Null until the person types a name: the field then shows the name of the site.
  const [editedName, setEditedName] = useState<string | null>(typed.name || null)
  // The list follows what the person types, not the repository that a click puts in the field.
  const [filter, setFilter] = useState("")
  const [linkError, setLinkError] = useState<string | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [showMissing, setShowMissing] = useState(false)
  const ownershipRef = useRef<HTMLInputElement>(null)
  const lookup = useImportLookup(link)
  const choice = useImportToolChoice(lookup.state)
  const requests = useToolRequests()

  const text = MODE_TEXT[mode]
  const linkKind = importLinkKind(link)
  const site = linkKind === "site" ? foundSite(lookup.state) : null
  const canStart = lookupAllowsImport(lookup.state)
  const needsOwnership = linkKind === "site"
  const suggestedName = site?.siteName?.trim().slice(0, MAX_NAME_LENGTH) ?? ""
  const name = editedName ?? suggestedName
  const tool = mode === "site" ? choice.tool : null
  const isMissingShown = needsOwnership && showMissing && !confirmed
  const failure = start.error ? importErrorView(start.error) : null

  useEffect(() => clearPendingImport(), [])
  useEffect(() => onBusyChange(start.isPending), [onBusyChange, start.isPending])

  function changeLink(value: string) {
    setLink(value)
    setLinkError(null)
    start.reset()
    // The notice of a coming tool belongs to the click on its chip, not to a new address.
    if (choice.tool?.state === "soon") choice.select(null)
  }

  function switchMode() {
    setMode(mode === "site" ? "repository" : "site")
    changeLink("")
    setFilter("")
  }

  /** A link that Doxa cannot read says why when the person leaves the field or presses Enter. */
  function explainLink() {
    if (link.trim() !== "" && linkKind === null) setLinkError(importLinkError(link))
  }

  function handleLinkKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") explainLink()
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (start.isPending || !canStart) return
    const problem = importLinkError(link)
    setLinkError(problem)
    if (problem) return
    if (needsOwnership && !confirmed) {
      setShowMissing(true)
      ownershipRef.current?.focus()
      return
    }
    try {
      const { projectId } = await start.mutateAsync({
        repository: link.trim(),
        ...(needsOwnership ? { confirmOwnership: true } : {}),
        ...(name.trim() ? { name: name.trim() } : {}),
        ...(teamId ? { teamId } : {}),
      })
      await navigate({ to: "/dashboard/projects/$projectId/import", params: { projectId } })
    } catch {
      // The mutation error renders in the dialog.
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="flex min-h-0 flex-col">
      <DialogHeader className="flex-row items-start gap-3.5 border-b-0 pb-1">
        <span
          aria-hidden="true"
          className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-wash text-primary-text"
        >
          {mode === "site" ? <FileInput className="size-[18px]" /> : <Github className="size-[18px]" />}
        </span>
        <span className="flex min-w-0 flex-col gap-1.5">
          <DialogTitle className="text-balance">{text.title}</DialogTitle>
          <DialogDescription className="text-pretty">{text.description}</DialogDescription>
        </span>
      </DialogHeader>

      <DialogBody className="min-h-0 space-y-5 overflow-y-auto pt-4 scrollbar-subtle">
        <div className="flex flex-col gap-2">
          <Label htmlFor={LINK_ID}>{text.label}</Label>
          <ImportAddressField
            id={LINK_ID}
            kind={mode}
            lookup={lookup.state}
            value={link}
            placeholder={mode === "site" ? choice.placeholder : REPOSITORY_LINK_PLACEHOLDER}
            autoFocus
            aria-invalid={linkError !== null}
            aria-describedby={`${LINK_ID}-help`}
            onPaste={lookup.onPaste}
            onBlur={explainLink}
            onKeyDown={handleLinkKeyDown}
            onChange={(event) => {
              changeLink(event.target.value)
              setFilter(event.target.value)
            }}
          />
          <div id={`${LINK_ID}-help`} className="min-h-5 text-[13px] leading-5 text-muted-foreground">
            {linkError ? (
              <span role="alert" className="text-destructive">
                {linkError}
              </span>
            ) : (
              <div aria-live="polite">
                {lookup.state.status === "idle" ? (
                  mode === "site" ? (
                    sitePasteHint(tool)
                  ) : (
                    "Doxa finds the docs folder in the repository. A link to a folder works too."
                  )
                ) : (
                  <ImportLookupStatus state={lookup.state} />
                )}
              </div>
            )}
          </div>
        </div>

        {tool?.state === "soon" ? <SoonToolNotice tool={tool} requests={requests} /> : null}
        {mode === "site" ? <ImportToolChips selected={tool} onSelect={choice.select} /> : null}
        {mode === "repository" ? (
          <ImportRepositoryChoices filter={filter} link={link} onSelect={(fullName) => changeLink(fullName)} />
        ) : null}

        {canStart ? (
          <div className="flex flex-col gap-4 border-t border-divider pt-[18px]">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={NAME_ID}>Project name</Label>
              <Input
                id={NAME_ID}
                value={name}
                maxLength={MAX_NAME_LENGTH}
                placeholder="The name in your docs settings"
                autoComplete="off"
                aria-describedby={`${NAME_ID}-help`}
                onChange={(event) => setEditedName(event.target.value)}
              />
              <p id={`${NAME_ID}-help`} className="text-[13px] leading-5 text-label">
                {suggestedName
                  ? "From your docs settings. You can change it later."
                  : "Optional. Without a name, Doxa uses the name in your docs settings."}
              </p>
            </div>
            {needsOwnership ? (
              <OwnershipCheck
                id={OWNERSHIP_ID}
                checked={confirmed}
                showMissing={isMissingShown}
                inputRef={ownershipRef}
                onCheckedChange={(checked) => {
                  setConfirmed(checked)
                  if (checked) setShowMissing(false)
                }}
              />
            ) : null}
          </div>
        ) : null}

        {failure ? (
          <ImportNotice
            tone={failure.action === "install_app" ? "warning" : "danger"}
            title={failure.title}
            action={
              failure.action === "install_app" ? (
                <Button size="sm" asChild>
                  <a href={getApiUrl("/github/install")} onClick={() => writePendingImport({ kind: "new", link, name })}>
                    <Github aria-hidden="true" />
                    Install the GitHub App
                  </a>
                </Button>
              ) : null
            }
          >
            {failure.description}
            {failure.action === "install_app" ? " You return here after the install." : null}
          </ImportNotice>
        ) : null}
      </DialogBody>

      <DialogFooter className="sm:items-center">
        <button
          type="button"
          className="self-center text-[13px] font-medium text-primary-text underline-offset-3 hover:underline sm:mr-auto"
          disabled={start.isPending}
          onClick={switchMode}
        >
          {text.switchTo}
        </button>
        <Button type="button" variant="outline" size="sm" disabled={start.isPending} onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="submit"
          size="sm"
          disabled={start.isPending || !canStart}
          aria-describedby={isMissingShown ? ownershipMissingId(OWNERSHIP_ID) : undefined}
        >
          {start.isPending ? <Loader2 aria-hidden="true" className="animate-spin" /> : <FileInput aria-hidden="true" />}
          {start.isPending ? "Starting…" : importLabel(site)}
        </Button>
      </DialogFooter>
    </form>
  )
}

/** "Import 54 pages" once Doxa counted the pages of the site, else "Import docs". */
function importLabel(site: Extract<DocsImportLookupDto, { kind: "site" }> | null): string {
  return site?.pageCount ? `Import ${countOf(site.pageCount, "page")}` : "Import docs"
}
