import { Check, Loader2 } from "lucide-react"
import type { DocsImportDto } from "@doxahq/contracts/docs-import"

import { cn } from "~/lib/utils"

const STEPS = [
  { title: "In the queue", text: "The import starts in a moment." },
  { title: "Import the docs", text: "Doxa reads the files, converts the pages and copies the images." },
  { title: "Site ready", text: "You get the site, a report, and a check of every old URL." },
] as const

/** The steps of a running import. The API knows three states, so no percentage is shown. */
export function ImportProgress({ status }: { status: DocsImportDto["status"] }) {
  const current = status === "queued" ? 0 : 1
  return (
    <section aria-label="Import progress" aria-live="polite" className="surface-card">
      <ol>
        {STEPS.map((step, index) => (
          <li key={step.title} aria-current={index === current ? "step" : undefined} className="flex items-start gap-3.5 border-t border-divider px-5 py-4 first:border-t-0">
            <StepMark number={index + 1} state={index < current ? "done" : index === current ? "current" : "upcoming"} />
            <div className="flex min-w-0 flex-col gap-0.5">
              <p className={cn("text-sm font-medium", index === current ? "text-foreground" : "text-muted-foreground")}>
                {step.title}
              </p>
              <p className="text-[13px] leading-5 text-muted-foreground">{step.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

function StepMark({ number, state }: { number: number; state: "done" | "current" | "upcoming" }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-6 shrink-0 items-center justify-center rounded-full border font-mono text-[11px]",
        state === "done" && "border-success/35 bg-success/10 text-success",
        state === "current" && "border-primary bg-primary-wash text-primary-text",
        state === "upcoming" && "border-border text-label",
      )}
    >
      {state === "done" ? (
        <Check className="size-3.5" />
      ) : state === "current" ? (
        <Loader2 className="size-3.5 animate-spin" />
      ) : (
        number
      )}
    </span>
  )
}
