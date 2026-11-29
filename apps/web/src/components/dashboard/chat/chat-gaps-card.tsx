import type { DocsChatGapView } from "@doxahq/contracts/docs-chat-dashboard"
import { Copy, PenLine } from "lucide-react"
import { Link } from "@tanstack/react-router"
import { toast } from "sonner"

import { Button } from "~/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card"
import { gapAgentPrompt } from "~/lib/dashboard/docs-chat-model"

/**
 * Questions the docs did not answer, most asked first: what to write next. An
 * agent connected over MCP can fill a gap on a branch from the copied prompt.
 */
export function ChatGapsCard({ projectId, gaps }: { projectId: string; gaps: readonly DocsChatGapView[] }) {
  const copyPrompt = async (gap: DocsChatGapView) => {
    try {
      await navigator.clipboard.writeText(gapAgentPrompt({ projectId, question: gap.question, count: gap.count }))
      toast.success("Prompt copied. Read it before you paste it into an agent connected to Doxa.")
    } catch {
      toast.error("The browser did not allow copying.")
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Content gaps</CardTitle>
        <CardDescription>Questions from the last 30 days that the docs could not answer, most asked first.</CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        {gaps.length === 0 ? (
          <p className="px-6 pb-6 text-sm text-muted-foreground">No gaps yet. Questions the docs cannot answer show here.</p>
        ) : (
          <ul className="border-t border-border">
            {gaps.map((gap) => (
              <li key={gap.question} className="flex flex-wrap items-center gap-3 border-t border-border px-6 py-3 first:border-t-0">
                <div className="min-w-0 flex-1">
                  <p className="text-sm break-words text-foreground">{gap.question}</p>
                  <p className="font-mono text-[11px] text-muted-foreground">
                    ASKED {gap.count}× · LAST {new Date(gap.lastAskedAt).toLocaleDateString("en-US")}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => void copyPrompt(gap)}>
                    <Copy className="size-4" />
                    Copy agent prompt
                  </Button>
                  <Button asChild variant="ghost" size="sm">
                    <Link to="/dashboard/projects/$projectId/content" params={{ projectId }}>
                      <PenLine className="size-4" />
                      Write it
                    </Link>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
