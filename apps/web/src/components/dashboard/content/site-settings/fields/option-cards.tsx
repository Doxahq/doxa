import type { ReactNode } from "react"

import { onRadioGroupKeyDown } from "~/components/dashboard/content/site-settings/fields/controls"
import { cn } from "~/lib/utils"

export interface OptionCard<TValue extends string> {
  value: TValue
  label: string
  /** Marks the value that a site has until it chooses another one. */
  isDefault?: boolean
  /** A small picture of the option. It is decoration: the label names the option. */
  preview: ReactNode
}

/**
 * A single choice from a few options, shown as cards with a picture of each
 * option. It is an ARIA radio group: arrows move the choice, and only the
 * chosen card is in the Tab order.
 */
export function OptionCards<TValue extends string>({
  id,
  label,
  value,
  options,
  onValueChange,
  "aria-describedby": describedBy,
}: {
  id?: string
  label: string
  value: TValue
  options: readonly OptionCard<TValue>[]
  onValueChange: (value: TValue) => void
  "aria-describedby"?: string
}) {
  const values = options.map((option) => option.value)
  return (
    <div
      id={id}
      role="radiogroup"
      aria-label={label}
      aria-describedby={describedBy}
      className="grid max-w-2xl gap-3 sm:grid-cols-3"
    >
      {options.map((option) => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onValueChange(option.value)}
            onKeyDown={(event) => onRadioGroupKeyDown(event, values, value, onValueChange)}
            className={cn(
              "flex min-w-0 flex-col gap-2.5 rounded-lg border p-2.5 text-left transition-colors",
              selected ? "border-primary bg-primary/5" : "border-border hover:border-foreground/30",
            )}
          >
            <span className="flex items-center justify-between gap-2 px-0.5">
              <span className={cn("text-[13px] font-medium", selected ? "text-primary" : "text-foreground")}>
                {option.label}
              </span>
              {option.isDefault ? (
                <span className="rounded-sm border border-border px-1.5 font-mono text-[10px] tracking-[0.08em] text-muted-foreground uppercase">
                  Default
                </span>
              ) : null}
            </span>
            <span aria-hidden="true" className="pointer-events-none block min-w-0">
              {option.preview}
            </span>
          </button>
        )
      })}
    </div>
  )
}
