import { useId, useState, type ReactNode } from "react"
import { ChevronRight } from "lucide-react"

import { formatCount } from "~/lib/docs-import/import-model"
import { cn } from "~/lib/utils"

/** A titled list with its count, that opens and closes inside a card. */
export function DisclosureSection({
  title,
  description,
  count,
  initiallyOpen,
  children,
}: {
  title: string
  description: string
  count: number
  initiallyOpen: boolean
  children: ReactNode
}) {
  const panelId = useId()
  const [isOpen, setIsOpen] = useState(initiallyOpen)
  return (
    <div className="border-t border-divider first:border-t-0">
      <h3>
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={panelId}
          onClick={() => setIsOpen(!isOpen)}
          className="flex w-full items-center gap-2.5 px-5 py-3.5 text-left text-sm font-medium text-foreground transition-colors hover:bg-surface-hover focus-visible:-outline-offset-2"
        >
          <ChevronRight
            aria-hidden="true"
            className={cn("size-4 shrink-0 text-muted-foreground transition-transform", isOpen && "rotate-90")}
          />
          {title}
          <span className="ml-auto font-mono text-xs text-muted-foreground tabular-nums">{formatCount(count)}</span>
        </button>
      </h3>
      <div id={panelId} hidden={!isOpen}>
        <p className="border-t border-divider px-5 py-3 text-[13px] leading-5 text-muted-foreground">{description}</p>
        {children}
      </div>
    </div>
  )
}
