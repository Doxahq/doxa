import { DOCS_CHAT_MONTHLY_CAP_MAX, type DocsChatOverview } from "@doxahq/contracts/docs-chat-dashboard"
import { useState } from "react"
import { toast } from "sonner"

import { Button } from "~/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card"
import { Input } from "~/components/ui/input"
import { useDocsChatCap } from "~/lib/dashboard/use-docs-chat-cap"
import { getErrorMessage } from "~/lib/errors"

/**
 * The monthly chat cap: the most credits chat may use in a calendar month, so
 * chat never uses the credits that generations need. Only people who manage
 * billing change it.
 */
export function ChatCapCard({ projectId, overview }: { projectId: string; overview: DocsChatOverview }) {
  const [draft, setDraft] = useState(String(overview.monthlyCreditCap))
  const save = useDocsChatCap(projectId)
  const parsed = Number(draft)
  const isValid = draft.trim() !== "" && Number.isInteger(parsed) && parsed >= 0 && parsed <= DOCS_CHAT_MONTHLY_CAP_MAX
  const isChanged = isValid && parsed !== overview.monthlyCreditCap

  const submit = () => {
    if (!isChanged) return
    save.mutate(parsed, {
      onSuccess: () => toast.success("Chat cap saved."),
      onError: (cause) => toast.error(getErrorMessage(cause, "The chat cap was not saved.")),
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Monthly chat cap</CardTitle>
        <CardDescription>
          Each full answer costs {overview.pricePerAnswer} credits. A partial answer, or a question the docs do not answer, costs nothing. At the cap, readers get search
          results without an AI answer until the next month (UTC). The default is {overview.defaultMonthlyCreditCap.toLocaleString("en-US")} credits;
          0 pauses AI answers.
          {overview.siteDailyCapCredits !== null
            ? ` One site also stops at ${overview.siteDailyCapCredits.toLocaleString("en-US")} credits a day, against bots.`
            : ""}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {overview.canManageCap ? (
          <form
            className="flex flex-col items-start gap-4"
            onSubmit={(event) => {
              event.preventDefault()
              submit()
            }}
          >
            <div className="flex items-center gap-2">
              <Input
                aria-label="Monthly chat cap in credits"
                inputMode="numeric"
                className="w-40"
                value={draft}
                aria-invalid={!isValid}
                onChange={(event) => setDraft(event.currentTarget.value)}
              />
              <span className="text-sm text-muted-foreground">credits a month</span>
            </div>
            <Button type="submit" size="sm" disabled={!isChanged || save.isPending}>
              {save.isPending ? "Saving…" : "Save"}
            </Button>
          </form>
        ) : (
          <p className="text-sm text-muted-foreground">
            {overview.monthlyCreditCap.toLocaleString("en-US")} credits a month. Ask an owner or admin to change it.
          </p>
        )}
      </CardContent>
    </Card>
  )
}
