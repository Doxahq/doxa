import { useEffect, useState, type FormEvent, type ReactNode } from "react"
import { useNavigate } from "@tanstack/react-router"
import type { CreateDocsImportPreviewInput } from "@doxahq/contracts/docs-import"

import { ImportToolRow } from "~/components/marketing/import/import-tool-row"
import { importLinkError, importLinkFromSearch } from "~/lib/docs-import/import-link"
import { importErrorView, isUnreadableRepository } from "~/lib/docs-import/import-model"
import { lookupSummary, siteReadHint } from "~/lib/docs-import/import-tools"
import { useImportLookup, type ImportLookupState } from "~/lib/docs-import/use-import-lookup"
import { useStartImportPreview } from "~/lib/docs-import/use-import-preview"
import { useImportToolChoice } from "~/lib/docs-import/use-import-tool-choice"
import { signUpToImportUrl } from "~/lib/marketing/import"

type EntryPoint = NonNullable<CreateDocsImportPreviewInput["entryPoint"]>

const DEFAULT_NOTE =
  "For published docs and public GitHub repositories. No account needed. The preview has a private link and lasts 24 hours."

/**
 * The paste box of the import page and the migrate pages. It starts a public
 * preview and opens its private link. A docs address makes a preview from the
 * published site, and a GitHub link from the repository.
 *
 * `?repo=` with a repository or a docs address fills the box. The pages are static, so the browser reads
 * it after the page loads. The import still starts with a click: a link that
 * a person only opens must not start work.
 */
export function ImportBox({ entryPoint }: { entryPoint: EntryPoint }) {
  const navigate = useNavigate()
  const start = useStartImportPreview()
  const [link, setLink] = useState("")
  const [isLeadLink, setIsLeadLink] = useState(false)
  const [linkError, setLinkError] = useState<string | null>(null)
  const lookup = useImportLookup(link)
  const choice = useImportToolChoice(lookup.state)

  useEffect(() => {
    const repo = importLinkFromSearch(window.location.search)
    if (!repo) return
    setLink(repo)
    setIsLeadLink(true)
  }, [])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (start.isPending) return
    const problem = importLinkError(link)
    setLinkError(problem)
    if (problem) return
    try {
      const { token } = await start.mutateAsync({
        repository: link.trim(),
        entryPoint: isLeadLink ? "lead_link" : entryPoint,
      })
      await navigate({ to: "/import/$token", params: { token } })
    } catch {
      // The error shows under the box.
    }
  }

  return (
    <form className="ibox" noValidate onSubmit={(event) => void handleSubmit(event)}>
      <ImportToolRow selected={choice.tool} onSelect={choice.select} />
      <div className="ibox__row">
        <label className="ibox__k" htmlFor="import-repository">
          DOCS
        </label>
        <input
          id="import-repository"
          value={link}
          placeholder={choice.placeholder}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-label="Docs address or GitHub repository"
          aria-invalid={linkError !== null}
          aria-describedby="import-repository-note"
          onPaste={lookup.onPaste}
          onChange={(event) => {
            setLink(event.target.value)
            setLinkError(null)
            start.reset()
          }}
        />
        <button className="btn btn--light" type="submit" disabled={start.isPending}>
          {start.isPending ? "Starting…" : "Preview my docs ›"}
        </button>
      </div>
      <div id="import-repository-note" className="ibox__note">
        {linkError ? (
          <span className="ibox__error" role="alert">
            {linkError}
          </span>
        ) : start.error ? (
          <StartFailure error={start.error} />
        ) : (
          <span aria-live="polite">
            {lookup.state.status !== "idle" ? (
              <LookupNote state={lookup.state} />
            ) : choice.tool?.state === "ready" ? (
              siteReadHint(choice.tool)
            ) : (
              DEFAULT_NOTE
            )}
          </span>
        )}
      </div>
    </form>
  )
}

function StartFailure({ error }: { error: Error }) {
  const failure = importErrorView(error)
  const isUnreadable = isUnreadableRepository(error)
  return (
    <span className="ibox__error" role="alert">
      <b>{isUnreadable ? "Doxa cannot read this repository" : failure.title}.</b>{" "}
      {isUnreadable ? (
        <>
          Check the link. If the repository is private, <a href={signUpToImportUrl()}>sign up</a> and import it from your
          dashboard.
        </>
      ) : (
        failure.description
      )}
    </span>
  )
}

function LookupNote({ state }: { state: Exclude<ImportLookupState, { status: "idle" }> }): ReactNode {
  if (state.status === "loading") return "Looking for your docs…"
  if (state.status === "found") return <span className="ibox__found">{lookupSummary(state.lookup)}</span>
  const view = importErrorView(state.error)
  return (
    <span className="ibox__warn">
      <b>{view.title}.</b> {view.description}
    </span>
  )
}
