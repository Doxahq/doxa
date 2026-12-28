import { useState } from "react"

import { Button } from "~/components/ui/button"
import { captureBrowserEvent } from "~/lib/analytics/capture-browser-event"
import { CONTACT_EMAIL } from "~/lib/marketing/links"

const BLOCKERS = [
  { value: "git_sync", label: "Git sync" },
  { value: "missing_feature", label: "Something is missing" },
  { value: "price", label: "Price" },
  { value: "other", label: "Other" },
] as const

/** One question, one click. Only the choice is sent, so details go by email. */
export function ImportBlockerQuestion() {
  const [isAnswered, setIsAnswered] = useState(false)
  return (
    <section aria-label="What stops you from switching?" className="surface-card flex flex-col gap-3 px-5 py-4">
      <p className="text-sm font-medium text-foreground">What stops you from switching?</p>
      <div aria-live="polite">
        {isAnswered ? (
          <p className="text-[13px] leading-5 text-muted-foreground">
            Thank you. To tell us more, write to{" "}
            <a href={`mailto:${CONTACT_EMAIL}`} className="text-primary-text underline-offset-4 hover:underline">
              {CONTACT_EMAIL}
            </a>
            .
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {BLOCKERS.map(({ value, label }) => (
              <Button
                key={value}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  captureBrowserEvent("import_blocker_selected", { blocker: value })
                  setIsAnswered(true)
                }}
              >
                {label}
              </Button>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
