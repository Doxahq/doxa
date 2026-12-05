import { Check, Copy } from "lucide-react"

import { Button } from "~/components/ui/button"
import { cn } from "~/lib/utils"

interface CopyValueButtonProps {
  /** Names the value, such as "DNS name". */
  label: string
  isCopied: boolean
  onCopy: () => void
}

/** An icon button whose copy icon turns into a check mark for a moment, like the docs code blocks. */
export function CopyValueButton({ label, isCopied, onCopy }: CopyValueButtonProps) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="size-7! shrink-0"
      aria-label={isCopied ? `${label} copied` : `Copy ${label}`}
      title={`Copy ${label}`}
      onClick={onCopy}
    >
      <span className="relative size-3.5 shrink-0">
        <Copy
          aria-hidden="true"
          className={cn(
            "absolute inset-0 size-3.5 transition-[opacity,scale] duration-150",
            isCopied ? "scale-90 opacity-0" : "scale-100 opacity-100",
          )}
        />
        <Check
          aria-hidden="true"
          className={cn(
            "absolute inset-0 size-3.5 text-success transition-[opacity,scale] duration-150",
            isCopied ? "scale-100 opacity-100" : "scale-90 opacity-0",
          )}
        />
      </span>
    </Button>
  )
}
