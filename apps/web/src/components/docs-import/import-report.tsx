import type { ReactNode } from "react"
import { Check } from "lucide-react"
import type { DocsImportReport, DocsImportReportItem, DocsImportSourceKind } from "@doxahq/contracts/docs-import"

import { FIELD_LABEL_CLASS, SectionLabel } from "~/components/dashboard/dashboard-header"
import { DisclosureSection } from "~/components/docs-import/disclosure-section"
import { ShortList } from "~/components/docs-import/short-list"
import { formatCount, reportSections } from "~/lib/docs-import/import-model"
import { cn } from "~/lib/utils"

/** Links a page path of the new site: to the editor in the dashboard, to the site on a public preview. */
export type RenderPageLink = (href: string) => ReactNode

/** What an import made and what a person must look at. The dashboard and the public preview both use it. */
export function ImportReport({
  report,
  sourceKind,
  renderPageLink,
}: {
  report: DocsImportReport
  sourceKind: DocsImportSourceKind
  renderPageLink: RenderPageLink
}) {
  const sections = reportSections(report, sourceKind)
  return (
    <section aria-label="Import report" className="flex flex-col gap-4">
      <SectionLabel>Report</SectionLabel>
      <ReportCounts report={report} />
      {sections.length > 0 ? (
        <div className="surface-card overflow-hidden">
          {sections.map((section, index) => (
            <DisclosureSection
              key={section.id}
              title={section.title}
              description={section.description}
              count={section.list.count}
              initiallyOpen={index === 0}
            >
              <ShortList
                items={section.list.items}
                total={section.list.count}
                renderItem={(item) => <ReportRow item={item} renderPageLink={renderPageLink} />}
              />
            </DisclosureSection>
          ))}
        </div>
      ) : (
        <p className="surface-card flex items-center gap-2.5 px-5 py-4 text-sm text-muted-foreground">
          <Check aria-hidden="true" className="size-4 shrink-0 text-success" />
          Everything came over. There is nothing to check.
        </p>
      )}
    </section>
  )
}

function ReportCounts({ report }: { report: DocsImportReport }) {
  const counts = [
    { label: "Pages", value: report.pageCount },
    { label: "Images", value: report.imageCount },
    { label: "Redirects", value: report.redirectCount },
  ]
  return (
    <dl className="surface-card grid grid-cols-3 divide-x divide-divider">
      {counts.map((count) => (
        <div key={count.label} className="flex min-w-0 flex-col gap-1.5 px-4 py-4 sm:px-5">
          <dt className={cn(FIELD_LABEL_CLASS, "truncate")}>{count.label}</dt>
          <dd className="font-mono text-2xl font-bold text-foreground tabular-nums">{formatCount(count.value)}</dd>
        </div>
      ))}
    </dl>
  )
}

function ReportRow({ item, renderPageLink }: { item: DocsImportReportItem; renderPageLink: RenderPageLink }) {
  // A page that the sync kept has no source file, only its path on the site.
  const title = item.sourcePath || item.detail
  return (
    <div className="flex flex-col gap-1.5 px-5 py-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="min-w-0 font-mono text-[12.5px] break-all text-foreground">{title}</span>
        {item.href ? renderPageLink(item.href) : null}
      </div>
      <p className="text-[13px] leading-5 break-words text-muted-foreground">
        {item.detail && item.detail !== title ? (
          <code className="mr-2 rounded-sm bg-code px-1.5 py-0.5 font-mono text-xs break-all text-body">{item.detail}</code>
        ) : null}
        {item.message}
      </p>
    </div>
  )
}
