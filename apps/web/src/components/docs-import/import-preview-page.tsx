import { useRef, useState } from "react"
import { Link } from "@tanstack/react-router"
import type { DocsImportDto } from "@doxahq/contracts/docs-import"
import { ExternalLink, Github, Loader2 } from "lucide-react"

import { PageBody, PageHeading, SectionLabel } from "~/components/dashboard/dashboard-header"
import { Bar, PageBodySkeleton, PageHeadingSkeleton, TextBar } from "~/components/dashboard/skeletons/skeleton-kit"
import { ImportNotice } from "~/components/docs-import/import-notice"
import { OwnershipCheck, ownershipMissingId } from "~/components/docs-import/ownership-check"
import { ImportProgress } from "~/components/docs-import/import-progress"
import { ImportReport } from "~/components/docs-import/import-report"
import { SiteComparison } from "~/components/docs-import/site-comparison"
import { LogoWordmark } from "~/components/navigation/logo"
import { Button } from "~/components/ui/button"
import { claimNextStep } from "~/lib/docs-import/claim"
import { sitePageUrl } from "~/lib/docs-import/comparison-model"
import { importLinkOf } from "~/lib/docs-import/import-link"
import {
  importErrorView,
  importFailureView,
  isImportRunning,
  previewLoadFailure,
  previewTimeLeft,
  type ImportFailureView,
} from "~/lib/docs-import/import-model"
import { importToolName } from "~/lib/docs-import/import-tools"
import { useImportPreview } from "~/lib/docs-import/use-import-preview"
import { writePendingImport } from "~/lib/docs-import/pending-import"
import { useKeepSite } from "~/lib/docs-import/use-keep-site"
import { signUpToImportUrl } from "~/lib/marketing/import"
import { getApiUrl } from "~/lib/platform-api"

/** The public preview is a page to read, outside the dashboard, so it keeps a narrow column. */
const PREVIEW_COLUMN = "max-w-3xl"

/**
 * `/import/<token>`: the private link of a public preview. It shows the
 * progress, then the new site, the report, and "Keep this site".
 *
 * The docs hosts refuse a frame of another site, so the preview opens in its
 * own tab and not inside this page.
 */
export function ImportPreviewPage({ token, isSignedIn }: { token: string; isSignedIn: boolean }) {
  const { query, claim } = useImportPreview(token)
  const preview = query.data
  const isReady = preview?.status === "ready" && preview.projectId === null
  const { keepSite, rememberSite } = useKeepSite({ token, isSignedIn, isReady, claim })

  return (
    <div className="flex min-h-dvh flex-col bg-background font-sans">
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-divider px-4 sm:px-6">
        <Link to="/" aria-label="Doxa home">
          <LogoWordmark />
        </Link>
        <Button variant="ghost" size="sm" asChild>
          {isSignedIn ? <Link to="/dashboard">Dashboard</Link> : <Link to="/import">Import other docs</Link>}
        </Button>
      </header>
      <main className="flex flex-1 flex-col">
        <PreviewBody
          preview={preview}
          loadError={query.error}
          claimError={claim.error}
          isClaiming={claim.isPending || claim.isSuccess}
          onKeep={keepSite}
          onInstall={rememberSite}
        />
      </main>
    </div>
  )
}

function PreviewBody({
  preview,
  loadError,
  claimError,
  isClaiming,
  onKeep,
  onInstall,
}: {
  preview: DocsImportDto | undefined
  loadError: Error | null
  claimError: Error | null
  isClaiming: boolean
  onKeep: (confirmOwnership: boolean) => void
  onInstall: () => void
}) {
  if (!preview) {
    return loadError ? <PreviewFailure failure={previewLoadFailure(loadError)} /> : <ImportPreviewSkeleton />
  }
  if (preview.projectId !== null) {
    return <PreviewFailure failure={importFailureView({ code: "import_already_claimed", message: "" })} />
  }
  if (preview.status === "failed") {
    return (
      <PreviewFailure
        failure={importFailureView(preview.error ?? { code: "import_failed", message: "" })}
        link={importLinkOf(preview)}
      />
    )
  }
  if (isImportRunning(preview)) {
    return (
      <PageBody className={PREVIEW_COLUMN}>
        <PageHeading
          label="Preview"
          title="Importing your docs"
          description={`Doxa makes a site from ${preview.repository}. Keep this page open, or save its link and come back.`}
        />
        <ImportProgress status={preview.status} />
      </PageBody>
    )
  }

  const { report, siteUrl } = preview
  const tool = report ? `${importToolName(report.tool)} docs` : "docs"
  const fromSite = preview.sourceKind === "site"
  return (
    <PageBody className={PREVIEW_COLUMN}>
      <PageHeading
        label="Preview"
        title="Your docs on Doxa"
        description={`The ${tool} ${fromSite ? "at" : "of"} ${preview.repository}, as a Doxa site.`}
        actions={
          siteUrl ? (
            <Button variant="outline" asChild>
              <a href={siteUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink aria-hidden="true" />
                Open preview
              </a>
            </Button>
          ) : null
        }
      />
      <KeepSiteCard
        fromSite={fromSite}
        expiresAt={preview.expiresAt}
        claimError={claimError}
        isClaiming={isClaiming}
        onKeep={onKeep}
        onInstall={onInstall}
      />
      {report ? (
        <ImportReport
          report={report}
          sourceKind={preview.sourceKind}
          renderPageLink={(href) =>
            siteUrl ? (
              <a
                href={sitePageUrl(siteUrl, href)}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-[12.5px] break-all text-primary-text underline-offset-4 hover:underline"
              >
                {href}
              </a>
            ) : null
          }
        />
      ) : null}
      {preview.sourceSiteUrl ? <SiteComparison value={preview} /> : null}
    </PageBody>
  )
}

/** `fromSite`: Doxa read the published site, so keeping it needs the ownership box and never the GitHub App. */
function KeepSiteCard({
  fromSite,
  expiresAt,
  claimError,
  isClaiming,
  onKeep,
  onInstall,
}: {
  fromSite: boolean
  expiresAt: string | null
  claimError: Error | null
  isClaiming: boolean
  onKeep: (confirmOwnership: boolean) => void
  onInstall: () => void
}) {
  const [confirmed, setConfirmed] = useState(false)
  const [showMissing, setShowMissing] = useState(false)
  const boxRef = useRef<HTMLInputElement>(null)
  const timeLeft = expiresAt ? previewTimeLeft(expiresAt) : null
  const nextStep = claimError ? claimNextStep(claimError) : null

  function keep() {
    if (fromSite && !confirmed) {
      setShowMissing(true)
      boxRef.current?.focus()
      return
    }
    onKeep(fromSite)
  }

  return (
    <section aria-label="Keep this site" className="surface-card flex flex-col gap-4 px-5 py-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <SectionLabel>Keep this site</SectionLabel>
          <p className="max-w-lg text-[13px] leading-5 text-muted-foreground">
            {timeLeft ? `This preview goes offline in ${timeLeft}. ` : null}
            Only people with this link can find it. With a free account you keep the site, edit it, and move your domain
            when you are ready.
          </p>
        </div>
        <Button
          className="shrink-0 self-start sm:self-auto"
          disabled={isClaiming}
          aria-describedby={showMissing ? ownershipMissingId(KEEP_OWNERSHIP_ID) : undefined}
          onClick={keep}
        >
          {isClaiming ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
          {isClaiming ? "Moving the site…" : "Keep this site"}
        </Button>
      </div>
      {fromSite ? (
        <OwnershipCheck
          id={KEEP_OWNERSHIP_ID}
          checked={confirmed}
          showMissing={showMissing && !confirmed}
          inputRef={boxRef}
          onCheckedChange={(checked) => {
            setConfirmed(checked)
            if (checked) setShowMissing(false)
          }}
        />
      ) : null}
      {claimError && nextStep !== "sign_in" ? (
        <ClaimProblem error={claimError} needsApp={!fromSite && nextStep === "install_app"} onInstall={onInstall} />
      ) : null}
    </section>
  )
}

const KEEP_OWNERSHIP_ID = "keep-site-ownership"

function ClaimProblem({ error, needsApp, onInstall }: { error: Error; needsApp: boolean; onInstall: () => void }) {
  const view = importErrorView(error)
  return (
    <ImportNotice
      tone={needsApp ? "warning" : "danger"}
      title={view.title}
      action={
        needsApp ? (
          <Button size="sm" asChild>
            <a href={getApiUrl("/github/install")} onClick={onInstall}>
              <Github aria-hidden="true" />
              Install the GitHub App
            </a>
          </Button>
        ) : null
      }
    >
      {view.description}
      {needsApp ? " You return here after the install." : null}
    </ImportNotice>
  )
}

/** A link that shows no site: it expired, somebody kept the site, or the import failed. */
function PreviewFailure({ failure, link }: { failure: ImportFailureView; link?: string }) {
  return (
    <PageBody className={PREVIEW_COLUMN}>
      <PageHeading label="Preview" title={failure.title} description={failure.description} />
      <div className="flex flex-wrap gap-2">
        {failure.action === "none" ? (
          <Button asChild>
            <Link to="/dashboard">Open the dashboard</Link>
          </Button>
        ) : failure.action === "install_app" ? (
          // The app belongs to an account, so a private repository goes on in the dashboard.
          <Button asChild>
            <a
              href={signUpToImportUrl()}
              onClick={() => (link ? writePendingImport({ kind: "new", link, name: "" }) : undefined)}
            >
              Import with an account
            </a>
          </Button>
        ) : (
          <Button asChild>
            {/* A full page load: the import page reads the link from the address. */}
            <a href={link ? `/import?repo=${encodeURIComponent(link)}` : "/import"}>
              {failure.action === "try_again" ? "Try again" : "Import docs"}
            </a>
          </Button>
        )}
      </div>
    </PageBody>
  )
}

/** The ready page before it loads: its heading, the "Keep this site" card and the counts. */
function ImportPreviewSkeleton() {
  return (
    <PageBodySkeleton label="Loading preview" className={PREVIEW_COLUMN}>
      <PageHeadingSkeleton label="Preview" title="Your docs on Doxa" description={<TextBar width="20rem" className="text-sm leading-6" />} />
      <div className="surface-card flex flex-col gap-2 px-5 py-5">
        <SectionLabel>Keep this site</SectionLabel>
        <TextBar width="80%" className="text-[13px] leading-5" />
        <TextBar width="55%" className="text-[13px] leading-5" />
      </div>
      <div className="surface-card grid grid-cols-3 divide-x divide-divider">
        {["Pages", "Images", "Redirects"].map((label) => (
          <div key={label} className="flex flex-col gap-1.5 px-5 py-4">
            <TextBar width="4rem" className="text-[11px]" />
            <Bar width="3rem" height="2rem" />
          </div>
        ))}
      </div>
    </PageBodySkeleton>
  )
}
