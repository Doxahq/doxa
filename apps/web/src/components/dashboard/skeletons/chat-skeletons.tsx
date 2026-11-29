import { CHAT_STAT_LABELS } from "~/components/dashboard/chat/chat-stats-row"
import { Bar, CardRowsSkeleton, PageBodySkeleton, PageHeadingSkeleton, TextBar } from "~/components/dashboard/skeletons/skeleton-kit"

export const CHAT_PAGE_DESCRIPTION =
  "What readers ask the AI assistant on your docs site, what it costs, and which questions your docs do not answer yet."

/** `RelatedPageNote`: two lines of text and its link button. */
export function RelatedPageNoteSkeleton() {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-muted px-4 py-3">
      <div className="flex min-w-0 flex-1 basis-64 flex-col gap-2">
        <Bar width="95%" height="0.75rem" />
        <Bar width="60%" height="0.75rem" />
      </div>
      <Bar width="13rem" height="2rem" className="rounded-md" />
    </div>
  )
}

/** The AI assistant page until its overview is there. */
export function ProjectChatSkeleton() {
  return (
    <PageBodySkeleton label="Loading AI assistant" className="max-w-4xl">
      <PageHeadingSkeleton label="Project" title="AI assistant" description={CHAT_PAGE_DESCRIPTION} />
      <section className="flex flex-col gap-4">
        <RelatedPageNoteSkeleton />
        <div className="surface-card grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
          {CHAT_STAT_LABELS.map((label) => (
            <div key={label} className="flex flex-col gap-1.5 px-5 py-4">
              <span className="font-mono text-[10.5px] tracking-[0.14em] text-muted-foreground uppercase">{label}</span>
              <TextBar width="5rem" className="text-sm" />
              <TextBar width="9rem" className="text-[12.5px]" />
            </div>
          ))}
        </div>
        <div className="surface-card flex flex-col gap-3 px-6 py-5">
          <Bar width="9rem" height="1rem" />
          <Bar width="80%" height="0.75rem" />
          <Bar width="12rem" height="2.25rem" className="rounded-md" />
        </div>
        <CardRowsSkeleton rows={["70%", "55%", "62%"]} />
      </section>
    </PageBodySkeleton>
  )
}
