import { useState, type FormEvent } from "react"
import { Link } from "@tanstack/react-router"
import type { UseMutationResult } from "@tanstack/react-query"
import {
  DOCS_IMPORT_LIMITS,
  type DocsImportUrlCheck,
  type DocsImportUrlResult,
} from "@doxahq/contracts/docs-import"
import { Loader2 } from "lucide-react"

import { TextArea } from "~/components/dashboard/content/site-settings/fields/controls"
import { SectionDescription, SectionLabel } from "~/components/dashboard/dashboard-header"
import { RelativeDate } from "~/components/dashboard/exact-date-tooltip"
import { ImportNotice } from "~/components/docs-import/import-notice"
import { ShortList } from "~/components/docs-import/short-list"
import { Badge } from "~/components/ui/badge"
import { Button } from "~/components/ui/button"
import { Label } from "~/components/ui/label"
import { countOf, formatCount, importErrorView, urlCheckSummary } from "~/lib/docs-import/import-model"
import { parseOldUrls } from "~/lib/docs-import/old-urls"

/** Does each URL of the old site open a page on the new one? The missing ones come first. */
export function OldUrlsSection({
  projectId,
  check,
  canCheck,
  canAccept,
  checkUrls,
  acceptMissing,
}: {
  projectId: string
  check: DocsImportUrlCheck | null
  canCheck: boolean
  /** Only a role that can change the domain can unlock it. */
  canAccept: boolean
  checkUrls: UseMutationResult<DocsImportUrlCheck, Error, string[]>
  acceptMissing: UseMutationResult<void, Error, void>
}) {
  const missing = check?.missingCount ?? 0
  return (
    <section aria-label="Old URLs" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <SectionLabel>Old URLs</SectionLabel>
        <SectionDescription>
          Links to your old docs are in search results, in your product and in emails. Each old URL must open a page on
          the new site.
        </SectionDescription>
      </div>

      {check ? (
        <div className="surface-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-4">
            <p className="text-sm font-medium text-foreground">{urlCheckSummary(check)}</p>
            <p className="text-[13px] text-muted-foreground">
              Checked <RelativeDate date={check.checkedAt} />
            </p>
          </div>
          <ShortList
            items={sortMissingFirst(check.results)}
            total={check.total}
            renderItem={(result) => <UrlRow projectId={projectId} result={result} />}
          />
        </div>
      ) : (
        <p className="surface-card px-5 py-4 text-sm text-muted-foreground">Doxa did not check the old URLs yet.</p>
      )}

      {check && missing > 0 ? (
        check.acceptedAt ? (
          <ImportNotice tone="info" title={`You chose to continue without ${countOf(missing, "URL")}`}>
            {missing === 1 ? "It opens" : "They open"} a “not found” page after you move the domain. You can still add
            redirects.
          </ImportNotice>
        ) : (
          <MissingUrls missing={missing} canAccept={canAccept} acceptMissing={acceptMissing} />
        )
      ) : null}

      {canCheck ? <MoreUrlsForm checkUrls={checkUrls} /> : null}
    </section>
  )
}

function sortMissingFirst(results: readonly DocsImportUrlResult[]): DocsImportUrlResult[] {
  return [...results.filter((result) => result.result === "missing"), ...results.filter((result) => result.result !== "missing")]
}

const RESULT_BADGE = {
  page: { label: "Same URL", variant: "success" },
  redirect: { label: "Redirect", variant: "muted" },
  missing: { label: "Missing", variant: "warning" },
} as const

function UrlRow({ projectId, result }: { projectId: string; result: DocsImportUrlResult }) {
  const badge = RESULT_BADGE[result.result]
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-3">
      <Badge variant={badge.variant} className="min-w-20 justify-center">
        {badge.label}
      </Badge>
      <span className="min-w-0 flex-1 font-mono text-[12.5px] break-all text-foreground">
        {result.from}
        {result.to && result.to !== result.from ? <span className="text-muted-foreground"> → {result.to}</span> : null}
      </span>
      {result.result === "missing" ? (
        <Link
          to="/dashboard/projects/$projectId/site/redirects"
          params={{ projectId }}
          className="text-[13px] font-medium text-primary-text underline-offset-4 hover:underline"
        >
          Add a redirect
        </Link>
      ) : null}
    </div>
  )
}

function MissingUrls({
  missing,
  canAccept,
  acceptMissing,
}: {
  missing: number
  canAccept: boolean
  acceptMissing: UseMutationResult<void, Error, void>
}) {
  return (
    <ImportNotice
      tone="warning"
      title={missing === 1 ? "1 old URL opens nothing" : `${formatCount(missing)} old URLs open nothing`}
      action={
        canAccept ? (
          <Button variant="outline" size="sm" disabled={acceptMissing.isPending} onClick={() => acceptMissing.mutate()}>
            {acceptMissing.isPending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            Continue without {missing === 1 ? "this URL" : "these URLs"}
          </Button>
        ) : null
      }
    >
      Add a redirect for each one, publish, then check again. If nobody needs {missing === 1 ? "it" : "them"}, continue
      without {missing === 1 ? "it" : "them"}.
      {acceptMissing.error ? (
        <span role="alert" className="mt-1 block text-destructive">
          {importErrorView(acceptMissing.error).description}
        </span>
      ) : null}
    </ImportNotice>
  )
}

function MoreUrlsForm({ checkUrls }: { checkUrls: UseMutationResult<DocsImportUrlCheck, Error, string[]> }) {
  const [text, setText] = useState("")
  const [problem, setProblem] = useState<string | null>(null)
  const [ignoredCount, setIgnoredCount] = useState(0)
  const error = problem ?? (checkUrls.error ? importErrorView(checkUrls.error).description : null)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (checkUrls.isPending) return
    const parsed = parseOldUrls(text)
    setProblem(parsed.error)
    setIgnoredCount(parsed.error ? 0 : parsed.ignoredCount)
    if (parsed.error) return
    try {
      await checkUrls.mutateAsync(parsed.urls)
      setText("")
    } catch {
      // The error shows below the field.
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-2 pt-2">
      <Label htmlFor="more-old-urls">Check more old URLs</Label>
      <TextArea
        id="more-old-urls"
        value={text}
        onValueChange={(value) => {
          setText(value)
          setProblem(null)
          setIgnoredCount(0)
        }}
        rows={4}
        spellCheck={false}
        placeholder={"https://docs.acme.com/getting-started\n/guides/install"}
        aria-describedby="more-old-urls-help"
        aria-invalid={error !== null}
        className="font-mono text-[12.5px]"
      />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p id="more-old-urls-help" className="max-w-xl text-[13px] leading-5 text-muted-foreground">
          {error ? (
            <span role="alert" className="text-destructive">
              {error}
            </span>
          ) : ignoredCount > 0 ? (
            `Doxa ignored ${countOf(ignoredCount, "line")} without a URL.`
          ) : (
            `One URL or path on each line, or the content of your old sitemap.xml. Up to ${formatCount(DOCS_IMPORT_LIMITS.maxExtraUrls)} at a time.`
          )}
        </p>
        <Button type="submit" variant="outline" size="sm" disabled={checkUrls.isPending}>
          {checkUrls.isPending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          {checkUrls.isPending ? "Checking…" : text.trim() ? "Check these URLs" : "Check again"}
        </Button>
      </div>
    </form>
  )
}
