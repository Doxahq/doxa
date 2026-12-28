import { useState, type FormEvent } from "react"
import type { UseMutationResult } from "@tanstack/react-query"
import type { DocsImportDto } from "@doxahq/contracts/docs-import"
import { Loader2 } from "lucide-react"

import { SiteComparison } from "~/components/docs-import/site-comparison"
import { Button } from "~/components/ui/button"
import { Input } from "~/components/ui/input"
import { Label } from "~/components/ui/label"
import { comparisonState } from "~/lib/docs-import/comparison-model"
import { SITE_LINK_PLACEHOLDER, siteLinkError } from "~/lib/docs-import/import-link"
import { importErrorView } from "~/lib/docs-import/import-model"

type Compare = UseMutationResult<DocsImportDto, Error, string | undefined>

/**
 * The comparison of an imported project, with the way to start it. An import
 * from a GitHub link does not know the live docs, so a person enters the
 * address. After a failure, the address can be the problem.
 */
export function CompareSiteSection({
  projectImport,
  canCompare,
  compare,
}: {
  projectImport: DocsImportDto
  canCompare: boolean
  compare: Compare
}) {
  const { status } = comparisonState(projectImport)
  // Without an address, a person who cannot start a comparison has nothing to see here.
  if (status === "none" && !canCompare) return null
  return (
    <SiteComparison value={projectImport}>
      {!canCompare ? null : status === "none" || status === "failed" ? (
        <LiveSiteForm initialSite={projectImport.sourceSiteUrl ?? ""} compare={compare} />
      ) : status === "ready" ? (
        <CompareAgain compare={compare} />
      ) : null}
    </SiteComparison>
  )
}

function CompareAgain({ compare }: { compare: Compare }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="outline" size="sm" disabled={compare.isPending} onClick={() => compare.mutate(undefined)}>
        {compare.isPending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
        Compare again
      </Button>
      {compare.error ? (
        <p role="alert" className="text-[13px] leading-5 text-destructive">
          {importErrorView(compare.error).description}
        </p>
      ) : null}
    </div>
  )
}

function LiveSiteForm({ initialSite, compare }: { initialSite: string; compare: Compare }) {
  const [site, setSite] = useState(initialSite)
  const [problem, setProblem] = useState<string | null>(null)
  const error = problem ?? (compare.error ? importErrorView(compare.error).description : null)

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (compare.isPending) return
    const linkError = siteLinkError(site)
    setProblem(linkError)
    if (!linkError) compare.mutate(site.trim())
  }

  return (
    <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-2">
      <Label htmlFor="live-docs-address">Address of your live docs</Label>
      <div className="flex flex-wrap items-center gap-2">
        <Input
          id="live-docs-address"
          value={site}
          placeholder={SITE_LINK_PLACEHOLDER}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-invalid={error !== null}
          aria-describedby="live-docs-address-help"
          className="min-w-0 flex-1 sm:max-w-md"
          onChange={(event) => {
            setSite(event.target.value)
            setProblem(null)
            compare.reset()
          }}
        />
        <Button type="submit" variant="outline" disabled={compare.isPending}>
          {compare.isPending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          Compare
        </Button>
      </div>
      <p id="live-docs-address-help" className="text-[13px] leading-5 text-muted-foreground">
        {error ? (
          <span role="alert" className="text-destructive">
            {error}
          </span>
        ) : (
          "Doxa only reads the pages. Your live docs do not change."
        )}
      </p>
    </form>
  )
}
