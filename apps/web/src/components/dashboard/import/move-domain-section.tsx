import { Link } from "@tanstack/react-router"
import { Globe, Lock } from "lucide-react"

import { SectionLabel } from "~/components/dashboard/dashboard-header"
import { Button } from "~/components/ui/button"

/** The last step. The Domains page shows the DNS record only when the old URLs are done. */
export function MoveDomainSection({ projectId, isLocked }: { projectId: string; isLocked: boolean }) {
  const Icon = isLocked ? Lock : Globe
  return (
    <section aria-label="Move your domain" className="flex flex-col gap-4">
      <SectionLabel>Move your domain</SectionLabel>
      <div className="surface-card flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3.5">
          <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="text-sm font-medium text-foreground">
              {isLocked ? "The DNS record is locked" : "The DNS record is ready"}
            </p>
            <p className="max-w-xl text-[13px] leading-5 text-muted-foreground">
              {isLocked
                ? "Doxa shows the record when every old URL opens a page, or when you continue without the missing ones. You can add the domain now, so its certificate is ready first."
                : "Add your domain and wait for its certificate. Then change one DNS record. Your old docs stay online until that change."}
            </p>
          </div>
        </div>
        <Button variant={isLocked ? "outline" : "default"} size="sm" className="shrink-0 self-start sm:self-auto" asChild>
          <Link to="/dashboard/projects/$projectId/site/domains" params={{ projectId }}>
            Open domains
          </Link>
        </Button>
      </div>
    </section>
  )
}
