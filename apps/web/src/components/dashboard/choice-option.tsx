import { cn } from "~/lib/utils"

/**
 * One answer in a `role="radiogroup"` of a dialog: a name, an optional
 * "Recommended" tag, and one line that says what the answer does.
 */
export function ChoiceOption(props: {
  title: string
  description: string
  recommended?: boolean
  selected: boolean
  disabled?: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={props.selected}
      disabled={props.disabled}
      onClick={props.onSelect}
      className={cn(
        "flex flex-col gap-0.5 border px-3 py-2.5 text-left transition-colors",
        props.selected
          ? "border-primary bg-primary-wash"
          : "border-border hover:bg-overlay",
      )}
    >
      <span className="text-sm font-medium text-foreground">
        {props.title}
        {props.recommended ? (
          <span className="ml-2 font-mono text-[10px] tracking-[0.12em] text-primary-text uppercase">
            Recommended
          </span>
        ) : null}
      </span>
      <span className="text-[13px] text-muted-foreground">{props.description}</span>
    </button>
  )
}
