import type { ReactNode } from "react"
import { Link } from "@tanstack/react-router"
import { readyDocsImportToolNames, type DocsImportDto } from "@doxahq/contracts/docs-import"
import { ExternalLink, Github, Loader2, RefreshCw } from "lucide-react"

import { EmptyState, PageBody, PageHeading } from "~/components/dashboard/dashboard-header"
import { RelativeDate } from "~/components/dashboard/exact-date-tooltip"
import { AdoptionSection } from "~/components/dashboard/import/adoption-section"
import { CompareSiteSection } from "~/components/dashboard/import/compare-site-section"
import { ImportBlockerQuestion } from "~/components/dashboard/import/import-blocker-question"
import { ImportFailure } from "~/components/dashboard/import/import-failure"
import { MoveDomainSection } from "~/components/dashboard/import/move-domain-section"
import { OldUrlsSection } from "~/components/dashboard/import/old-urls-section"
import { IMPORT_PAGE_DESCRIPTION, ProjectImportSkeleton } from "~/components/dashboard/skeletons/import-skeletons"
import { ImportNotice } from "~/components/docs-import/import-notice"
import { ImportProgress } from "~/components/docs-import/import-progress"
import { ImportReport } from "~/components/docs-import/import-report"
import { Button } from "~/components/ui/button"
import { useIsFirstLoad } from "~/lib/dashboard/use-first-load"
import { useProjectCapabilities } from "~/lib/dashboard/use-project-capabilities"
import { useProjectImport } from "~/lib/dashboard/use-project-import"
import {
  currentReport,
  currentUrlCheck,
  importErrorView,
  importFailureView,
  isImportRunning,
  syncChangesText,
} from "~/lib/docs-import/import-model"
import { importToolName } from "~/lib/docs-import/import-tools"
import { getApiUrl } from "~/lib/platform-api"
import { isRefusal } from "~/lib/queries/docs-import"

/**
 * The import of a project: the progress while it runs, then the report, the
 * comparison with the live docs, the check of the old URLs, and the move of
 * the domain.
 */
export function ProjectImportPage({ projectId }: { projectId: string }) {
  const state = useProjectImport(projectId)
  const { can } = useProjectCapabilities(projectId)
  const { data, error, refetch } = state.query

  const isFirstLoad = useIsFirstLoad([state.query])
  if (isFirstLoad) return <ProjectImportSkeleton />

  // A failed poll keeps the last state on screen. A refusal ends it: the project is gone.
  if (error && (!data || isRefusal(error))) {
    return (
      <ImportPageBody>
        <ImportNotice
          tone="danger"
          title="Could not load the import"
          action={
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              Try again
            </Button>
          }
        >
          {importErrorView(error).description}
        </ImportNotice>
      </ImportPageBody>
    )
  }

  const projectImport = data?.import
  if (!data || !projectImport) {
    return (
      <ImportPageBody>
        <EmptyState
          title="No import"
          description={`This project did not start from an import. To move docs from ${readyDocsImportToolNames()}, import them into a new project.`}
          action={
            <Button variant="outline" asChild>
              <Link to="/dashboard/projects/new" search={{ start: "import" }}>
                Import docs
              </Link>
            </Button>
          }
        />
      </ImportPageBody>
    )
  }

  if (isImportRunning(projectImport)) {
    return (
      <ImportPageBody description={`Doxa imports ${projectImport.repository}. You can close this page. The import continues.`}>
        <ImportProgress status={projectImport.status} />
      </ImportPageBody>
    )
  }

  if (projectImport.status === "failed") {
    return (
      <ImportPageBody>
        <ImportFailure
          failure={importFailureView(projectImport.error ?? { code: "import_failed", message: "" })}
          failed={projectImport}
        />
      </ImportPageBody>
    )
  }

  const report = currentReport(data)
  const canPublish = can("docs.publish")
  // After an adoption Doxa is the source of the docs, so they no longer sync from the old site.
  const canSync = canPublish && data.adoption === null
  return (
    <ImportPageBody
      description={IMPORT_PAGE_DESCRIPTION}
      actions={
        <div className="flex flex-wrap gap-2">
          {projectImport.siteUrl ? (
            <Button variant="outline" asChild>
              <a href={projectImport.siteUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink aria-hidden="true" />
                Open site
              </a>
            </Button>
          ) : null}
          {canSync ? (
            <Button disabled={state.isRunning || state.sync.isPending} onClick={() => state.sync.mutate()}>
              {state.isRunning || state.sync.isPending ? (
                <Loader2 aria-hidden="true" className="animate-spin" />
              ) : (
                <RefreshCw aria-hidden="true" />
              )}
              {state.isRunning || state.sync.isPending ? "Syncing…" : "Sync again"}
            </Button>
          ) : null}
        </div>
      }
    >
      <AdoptionSection projectId={projectId} adoption={data.adoption} canRun={can("generation.run")} />
      <SyncResult sync={data.latestSync} startError={state.sync.error} projectImport={projectImport} />
      {report ? (
        <ImportReport
          report={report}
          sourceKind={projectImport.sourceKind}
          renderPageLink={(href) => (
            <Link
              to="/dashboard/projects/$projectId/content"
              params={{ projectId }}
              search={{ page: href }}
              className="font-mono text-[12.5px] break-all text-primary-text underline-offset-4 hover:underline"
            >
              {href}
            </Link>
          )}
        />
      ) : null}
      <CompareSiteSection projectImport={projectImport} canCompare={canPublish} compare={state.compare} />
      <OldUrlsSection
        projectId={projectId}
        check={currentUrlCheck(data)}
        canCheck={canPublish}
        canAccept={can("domains.write")}
        checkUrls={state.checkUrls}
        acceptMissing={state.acceptMissing}
      />
      <MoveDomainSection projectId={projectId} isLocked={data.domainLocked} />
      <ImportBlockerQuestion />
    </ImportPageBody>
  )
}

function ImportPageBody({
  description,
  actions,
  children,
}: {
  description?: string
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <PageBody>
      <PageHeading label="Project" title="Import" description={description ?? IMPORT_PAGE_DESCRIPTION} actions={actions} />
      {children}
    </PageBody>
  )
}

/** Where the site comes from, and what the last "Sync again" did. */
function SyncResult({
  sync,
  startError,
  projectImport,
}: {
  sync: DocsImportDto | null
  startError: Error | null
  projectImport: DocsImportDto
}) {
  if (startError) {
    const failure = importErrorView(startError)
    return (
      <ImportNotice tone="danger" title={failure.title}>
        {failure.description}
      </ImportNotice>
    )
  }
  const fromSite = projectImport.sourceKind === "site"
  if (isImportRunning(sync)) {
    return (
      <ImportNotice tone="info" title={fromSite ? "Doxa reads the site again" : "Doxa reads the repository again"}>
        Your site stays online with its present pages. The report changes when the sync is done.
      </ImportNotice>
    )
  }
  if (sync?.status === "failed") {
    const failure = importFailureView(sync.error ?? { code: "import_failed", message: "" })
    return (
      <ImportNotice
        tone="danger"
        title={`The sync failed: ${lowerFirst(failure.title)}`}
        action={
          failure.action === "install_app" ? (
            <Button size="sm" asChild>
              <a href={getApiUrl("/github/install")}>
                <Github aria-hidden="true" />
                Install the GitHub App
              </a>
            </Button>
          ) : null
        }
      >
        {failure.description} Your site did not change.
      </ImportNotice>
    )
  }
  if (sync?.status === "ready" && sync.report) {
    return (
      <ImportNotice tone="success" title={syncChangesText(sync.report, sync.sourceKind)}>
        Synced with {sync.repository} <RelativeDate date={sync.finishedAt ?? sync.createdAt} />.
      </ImportNotice>
    )
  }
  const place = projectImport.report ? ` on ${importToolName(projectImport.report.tool)}` : ""
  if (fromSite) {
    return (
      <ImportNotice tone="info" title={`Imported from ${projectImport.repository}`}>
        Doxa read the site <RelativeDate date={projectImport.finishedAt ?? projectImport.createdAt} />. Your docs{place} did
        not change. When they change, sync again. Pages that your team edited in Doxa stay as they are.
      </ImportNotice>
    )
  }
  return (
    <ImportNotice tone="info" title={`Imported from ${projectImport.repository}`}>
      Your docs{place} did not change. When the repository changes, sync again. Pages that your team edited in Doxa stay
      as they are.
    </ImportNotice>
  )
}

function lowerFirst(text: string): string {
  return /^(GitHub|GitBook|Doxa)\b/.test(text) ? text : text.charAt(0).toLowerCase() + text.slice(1)
}
