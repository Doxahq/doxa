import type { DocsChatOverview } from "@doxahq/contracts/docs-chat-dashboard"

import { answeredPercent, answersLeft } from "~/lib/dashboard/docs-chat-model"

export const CHAT_STAT_LABELS = ["Questions", "Answered", "Not in the docs", "Credits"] as const

/** This month at a glance. */
export function ChatStatsRow({ overview }: { overview: DocsChatOverview }) {
  const { month } = overview
  const percent = answeredPercent(month)
  const stats = [
    { label: CHAT_STAT_LABELS[0], value: month.questions.toLocaleString("en-US"), detail: "This month" },
    { label: CHAT_STAT_LABELS[1], value: month.answered.toLocaleString("en-US"), detail: percent === null ? "No questions yet" : `${percent}% of questions` },
    { label: CHAT_STAT_LABELS[2], value: month.noAnswer.toLocaleString("en-US"), detail: "Free: they show what to write next" },
    {
      label: CHAT_STAT_LABELS[3],
      value: `${month.creditsUsed.toLocaleString("en-US")} / ${overview.monthlyCreditCap.toLocaleString("en-US")}`,
      detail: `About ${answersLeft(overview).toLocaleString("en-US")} answers left this month`,
    },
  ]
  return (
    <div className="surface-card grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
      {stats.map((stat) => (
        <div key={stat.label} className="flex flex-col gap-1.5 px-5 py-4">
          <span className="font-mono text-[10.5px] tracking-[0.14em] text-muted-foreground uppercase">{stat.label}</span>
          <span className="text-sm text-foreground">{stat.value}</span>
          <span className="text-[12.5px] text-muted-foreground">{stat.detail}</span>
        </div>
      ))}
    </div>
  )
}
