import type { Ref } from "react"

import { Checkbox } from "~/components/ui/checkbox"

export const OWNERSHIP_LABEL = "I own these docs, or I have the right to copy them."
export const OWNERSHIP_MISSING = "Tick this box to confirm that you may copy these docs."

/** The id of the message that says the box is missing, for the button's `aria-describedby`. */
export function ownershipMissingId(id: string): string {
  return `${id}-missing`
}

/**
 * The box that a site import needs: no GitHub App shows that the person may
 * use the content, so the person says it. `showMissing` explains a click on
 * the button without the tick.
 */
export function OwnershipCheck({
  id,
  checked,
  showMissing,
  inputRef,
  onCheckedChange,
}: {
  id: string
  checked: boolean
  showMissing: boolean
  inputRef?: Ref<HTMLInputElement>
  onCheckedChange: (checked: boolean) => void
}) {
  const missingId = ownershipMissingId(id)
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="flex cursor-pointer items-start gap-2.5 text-sm leading-5 text-body">
        <Checkbox
          id={id}
          ref={inputRef}
          checked={checked}
          required
          aria-invalid={showMissing}
          aria-describedby={showMissing ? missingId : undefined}
          className="mt-0.5"
          onChange={(event) => onCheckedChange(event.target.checked)}
        />
        <span>{OWNERSHIP_LABEL}</span>
      </label>
      {showMissing ? (
        <p id={missingId} role="alert" className="pl-6.5 text-[13px] leading-5 text-destructive">
          {OWNERSHIP_MISSING}
        </p>
      ) : null}
    </div>
  )
}
