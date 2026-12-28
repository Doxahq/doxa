import { SectionLabel } from "~/components/dashboard/dashboard-header"
import {
  Bar,
  PageBodySkeleton,
  PageHeadingSkeleton,
  TextBar,
} from "~/components/dashboard/skeletons/skeleton-kit"

export const IMPORT_PAGE_DESCRIPTION = "What came over from your old docs, and what to do before you move your domain."

/** The Import page: its heading, and the first card, which is the report or the progress. */
export function ProjectImportSkeleton() {
  return (
    <PageBodySkeleton label="Loading import">
      <PageHeadingSkeleton label="Project" title="Import" description={IMPORT_PAGE_DESCRIPTION} />
      <div className="flex flex-col gap-4">
        <SectionLabel>Report</SectionLabel>
        <div className="surface-card">
          {["42%", "56%", "38%"].map((width, index) => (
            <div key={index} className={index === 0 ? "flex gap-3.5 px-5 py-4" : "flex gap-3.5 border-t border-divider px-5 py-4"}>
              <Bar width="1.5rem" height="1.5rem" className="rounded-full" />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <TextBar width="8rem" className="text-sm" />
                <TextBar width={width} className="text-[13px] leading-5" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </PageBodySkeleton>
  )
}
