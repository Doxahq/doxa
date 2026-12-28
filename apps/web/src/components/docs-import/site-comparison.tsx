import { useState, type ReactNode } from "react"
import type {
  DocsImportComparison,
  DocsImportDto,
  DocsImportPageComparison,
  DocsImportSourceKind,
} from "@doxahq/contracts/docs-import"
import { CircleAlert, CircleCheck, ExternalLink, Loader2 } from "lucide-react"

import { SectionDescription, SectionLabel } from "~/components/dashboard/dashboard-header"
import { RelativeDate } from "~/components/dashboard/exact-date-tooltip"
import { DisclosureSection } from "~/components/docs-import/disclosure-section"
import { ShortList } from "~/components/docs-import/short-list"
import { Button } from "~/components/ui/button"
import {
  comparisonProgress,
  comparisonState,
  comparisonSummary,
  differenceLabel,
  sitePageUrl,
  UNREADABLE_REASONS,
} from "~/lib/docs-import/comparison-model"
import { formatCount } from "~/lib/docs-import/import-model"

/** Differences of one page that the list shows before "Show all". */
const SHORT_DIFFERENCES = 3

/**
 * Does each page hold the same content as the page on the live docs? The
 * dashboard and the public preview both use it. `children` holds what a
 * person can do, which a preview does not have.
 */
export function SiteComparison({ value, children }: { value: DocsImportDto; children?: ReactNode }) {
  const state = comparisonState(value)
  return (
    <section aria-label="Comparison with the live site" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <SectionLabel>Compare with the live site</SectionLabel>
        <SectionDescription>
          Doxa opens each page of your live docs and compares its headings, text, code, links and images with the new
          page. It does not compare the design.
        </SectionDescription>
      </div>
      {state.status === "none" ? null : state.status === "waiting" ? (
        <ComparisonStatus icon="running" title="The comparison starts in a moment" />
      ) : state.status === "running" ? (
        <ComparisonStatus icon="running" title={comparisonProgress(state.comparison)}>
          {hostOf(state.comparison)}
        </ComparisonStatus>
      ) : state.status === "failed" ? (
        <ComparisonStatus icon="problem" title="Doxa could not compare the pages">
          {state.comparison.message}
        </ComparisonStatus>
      ) : (
        <ComparisonResult comparison={state.comparison} siteUrl={value.siteUrl} sourceKind={value.sourceKind} />
      )}
      {children}
    </section>
  )
}

const STATUS_ICONS = {
  running: <Loader2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 animate-spin text-muted-foreground" />,
  problem: <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />,
  match: <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />,
} as const

function ComparisonStatus({ icon, title, children }: { icon: "running" | "problem"; title: string; children?: ReactNode }) {
  return (
    <div role="status" className="surface-card flex items-start gap-3 px-5 py-4">
      {STATUS_ICONS[icon]}
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-sm font-medium text-foreground tabular-nums">{title}</p>
        {children ? <p className="text-[13px] leading-5 break-words text-muted-foreground">{children}</p> : null}
      </div>
    </div>
  )
}

/** Where the import read the pages, for the descriptions of the lists. */
const SOURCE_WORDS: Record<DocsImportSourceKind, { newer: string; missing: string }> = {
  repository: {
    newer: "The live page can be newer than the page in the repository.",
    missing: "The sitemap of the live docs has these pages, but the repository does not.",
  },
  site: {
    newer: "The live page can have changed after Doxa read it.",
    missing: "The sitemap of the live docs has these pages, but the page list of the site does not.",
  },
}

function ComparisonResult({
  comparison,
  siteUrl,
  sourceKind,
}: {
  comparison: DocsImportComparison
  siteUrl: string | null
  sourceKind: DocsImportSourceKind
}) {
  const words = SOURCE_WORDS[sourceKind]
  const { pages, different, unreadablePages, unreadable, onlyLive, message, finishedAt } = comparison
  return (
    <div className="surface-card overflow-hidden">
      <div className="flex items-start gap-3 px-5 py-4">
        {STATUS_ICONS[different + unreadable === 0 ? "match" : "problem"]}
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="text-sm font-medium text-foreground">{comparisonSummary(comparison)}</p>
            <p className="text-[13px] text-muted-foreground">
              {hostOf(comparison)}
              {finishedAt ? (
                <>
                  , <RelativeDate date={finishedAt} />
                </>
              ) : null}
            </p>
          </div>
          {message ? <p className="text-[13px] leading-5 text-muted-foreground">{message}</p> : null}
        </div>
      </div>
      <div className="border-t border-divider empty:hidden">
        {different > 0 ? (
          <DisclosureSection
            title="Pages that differ"
            description={`Open both pages to see each difference. ${words.newer}`}
            count={different}
            initiallyOpen
          >
            <ShortList items={pages} total={different} renderItem={(page) => <DifferentPage page={page} siteUrl={siteUrl} />} />
          </DisclosureSection>
        ) : null}
        {unreadable > 0 ? (
          <DisclosureSection
            title="Pages that Doxa could not compare"
            description="These pages are on the new site. Compare them yourself, or compare again later."
            count={unreadable}
            initiallyOpen={different === 0}
          >
            <ShortList
              items={unreadablePages}
              total={unreadable}
              renderItem={({ href, liveUrl, reason }) => (
                <div className="flex flex-col gap-1.5 px-5 py-3.5">
                  <PageLinks href={href} liveUrl={liveUrl} siteUrl={siteUrl} />
                  <p className="text-[13px] leading-5 text-muted-foreground">{UNREADABLE_REASONS[reason]}</p>
                </div>
              )}
            />
          </DisclosureSection>
        ) : null}
        {onlyLive && onlyLive.count > 0 ? (
          <DisclosureSection
            title="Pages only on the live site"
            description={`${words.missing} They are often pages of another version or language.`}
            count={onlyLive.count}
            initiallyOpen={false}
          >
            <ShortList
              items={onlyLive.urls}
              total={onlyLive.count}
              renderItem={(url) => (
                <div className="px-5 py-3">
                  <OutsideLink href={url} label={url} className="font-mono text-[12.5px] break-all" />
                </div>
              )}
            />
          </DisclosureSection>
        ) : null}
      </div>
    </div>
  )
}

function DifferentPage({ page, siteUrl }: { page: DocsImportPageComparison; siteUrl: string | null }) {
  const [showsAll, setShowsAll] = useState(false)
  const { differences, differenceCount } = page
  const visible = showsAll ? differences : differences.slice(0, SHORT_DIFFERENCES)
  return (
    <div className="flex flex-col gap-2.5 px-5 py-3.5">
      <PageLinks href={page.href} liveUrl={page.liveUrl} siteUrl={siteUrl} />
      <dl className="flex flex-col gap-1.5">
        {visible.map((difference, index) => (
          <div key={index} className="grid gap-x-4 gap-y-0.5 text-[13px] leading-5 sm:grid-cols-[15rem_minmax(0,1fr)]">
            <dt className="text-muted-foreground">{differenceLabel(difference)}</dt>
            <dd className="min-w-0 break-words text-body">{difference.detail}</dd>
          </div>
        ))}
      </dl>
      {differences.length > visible.length ? (
        <Button type="button" variant="ghost" size="sm" className="-ml-3 self-start" onClick={() => setShowsAll(true)}>
          Show all {formatCount(differences.length)} differences
        </Button>
      ) : differenceCount > differences.length ? (
        <p className="text-[13px] text-muted-foreground">
          These are the first {formatCount(differences.length)} of {formatCount(differenceCount)} differences.
        </p>
      ) : null}
    </div>
  )
}

/** The path of a page, with a link to it on both sites. */
function PageLinks({ href, liveUrl, siteUrl }: { href: string; liveUrl: string; siteUrl: string | null }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <span className="min-w-0 font-mono text-[12.5px] break-all text-foreground">{href}</span>
      <span className="flex shrink-0 gap-4">
        <OutsideLink href={liveUrl} label="Live page" subject={href} />
        {siteUrl ? <OutsideLink href={sitePageUrl(siteUrl, href)} label="Doxa page" subject={href} /> : null}
      </span>
    </div>
  )
}

function OutsideLink({
  href,
  label,
  subject,
  className = "text-[13px]",
}: {
  href: string
  label: string
  /** Names the page for a screen reader, because each row has the same links. */
  subject?: string
  className?: string
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={subject ? `${label} ${subject}` : undefined}
      className={`${className} inline-flex items-center gap-1 text-primary-text underline-offset-4 hover:underline`}
    >
      {label}
      <ExternalLink aria-hidden="true" className="size-3 shrink-0" />
    </a>
  )
}

function hostOf({ siteUrl }: DocsImportComparison): string {
  return siteUrl.replace(/^https?:\/\//, "").replace(/\/$/, "")
}
