import type { DocsChatQuestionOutcome, DocsChatQuestionView } from "@doxahq/contracts/docs-chat-dashboard"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { useState } from "react"

import { SegmentedControl } from "~/components/dashboard/content/site-settings/fields/controls"
import { Badge } from "~/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card"
import { QUESTION_FILTERS, QUESTION_OUTCOME_LABELS } from "~/lib/dashboard/docs-chat-model"
import { docsChatQuestionsQueryOptions } from "~/lib/queries/docs-chat"

/** The newest questions and how they ended. */
export function ChatQuestionsCard({ projectId }: { projectId: string }) {
  const [filter, setFilter] = useState<DocsChatQuestionOutcome | "all">("all")
  // A filter change keeps the current list until the new one arrives.
  const query = useQuery({ ...docsChatQuestionsQueryOptions(projectId, filter), placeholderData: keepPreviousData })
  const items = query.data?.items ?? []

  return (
    <Card>
      <CardHeader className="gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-1.5">
          <CardTitle>Recent questions</CardTitle>
          <CardDescription>What readers asked, and how the assistant answered. Kept for 180 days.</CardDescription>
        </div>
        <SegmentedControl label="Show questions" value={filter} options={QUESTION_FILTERS} onValueChange={setFilter} />
      </CardHeader>
      <CardContent className="p-0">
        {items.length === 0 ? (
          <p className="px-6 pb-6 text-sm text-muted-foreground">No questions here yet.</p>
        ) : (
          <ul className="border-t border-border">
            {items.map((item) => (
              <QuestionRow key={item.id} item={item} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

function QuestionRow({ item }: { item: DocsChatQuestionView }) {
  return (
    <li className="flex flex-col gap-1.5 border-t border-border px-6 py-3 first:border-t-0">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-sm break-words text-foreground">{item.question}</p>
        <Badge variant={item.outcome === "answered" ? "secondary" : "outline"}>{QUESTION_OUTCOME_LABELS[item.outcome]}</Badge>
      </div>
      <p className="font-mono text-[11px] text-muted-foreground">
        {new Date(item.createdAt).toLocaleString("en-US")}
        {item.pageHref ? ` · FROM ${item.pageHref}` : ""}
        {item.creditsCharged > 0 ? ` · ${item.creditsCharged} CREDITS` : ""}
      </p>
      {item.citations.length > 0 ? (
        <p className="text-xs text-muted-foreground">Sources: {item.citations.map((citation) => citation.title).join(", ")}</p>
      ) : null}
    </li>
  )
}
