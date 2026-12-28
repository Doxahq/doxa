import type { ReactNode } from "react"
import { CircleAlert, CircleCheck, Info } from "lucide-react"

import { cn } from "~/lib/utils"

const TONES = {
  info: { box: "border-border bg-card", icon: "text-muted-foreground", Icon: Info },
  warning: { box: "border-warning/35 bg-warning/8", icon: "text-warning", Icon: CircleAlert },
  danger: { box: "border-destructive/35 bg-destructive/8", icon: "text-danger", Icon: CircleAlert },
  success: { box: "border-success/35 bg-success/8", icon: "text-success", Icon: CircleCheck },
} as const

/** A tinted box: what happened, and what to do next. */
export function ImportNotice({
  tone,
  title,
  children,
  action,
}: {
  tone: keyof typeof TONES
  title: string
  children?: ReactNode
  action?: ReactNode
}) {
  const { box, icon, Icon } = TONES[tone]
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={cn("flex items-start gap-3 rounded-lg border px-4 py-3.5", box)}>
      <Icon aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", icon)} />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium text-foreground">{title}</p>
          {children ? <div className="text-[13px] leading-5 break-words text-muted-foreground">{children}</div> : null}
        </div>
        {action ? <div className="flex flex-wrap gap-2">{action}</div> : null}
      </div>
    </div>
  )
}
