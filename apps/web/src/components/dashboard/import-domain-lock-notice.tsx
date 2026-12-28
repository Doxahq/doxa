import { Link } from "@tanstack/react-router"
import { Lock } from "lucide-react"

/** Why the CNAME record of an imported site is not shown yet, and where to continue. */
export function ImportDomainLockNotice({ projectId }: { projectId: string }) {
  return (
    <div className="flex items-start gap-2.5 rounded-md border border-border bg-warning/10 p-3 text-sm leading-6 text-foreground">
      <Lock aria-hidden="true" className="mt-1 size-4 shrink-0 text-warning" />
      <p>
        The CNAME record is locked. Some old URLs of your import do not work on Doxa yet, or were not checked.{" "}
        <Link
          to="/dashboard/projects/$projectId/import"
          params={{ projectId }}
          className="text-primary-text underline underline-offset-4 hover:text-foreground"
        >
          Check the old URLs
        </Link>
      </p>
    </div>
  )
}
