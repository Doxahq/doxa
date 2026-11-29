import type { ReactNode } from "react"

/**
 * A tinted note that points to the other half of a feature, with its link
 * button on the right (under the text on a narrow screen).
 */
export function RelatedPageNote({ children, action }: { children: ReactNode; action: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-muted px-4 py-3">
      <p className="min-w-0 flex-1 basis-64 text-sm text-muted-foreground">{children}</p>
      {action}
    </div>
  )
}
