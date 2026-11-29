import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { Settings2 } from "lucide-react"
import type { ReactNode } from "react"

import { ChatCapCard } from "~/components/dashboard/chat/chat-cap-card"
import { ChatGapsCard } from "~/components/dashboard/chat/chat-gaps-card"
import { ChatQuestionsCard } from "~/components/dashboard/chat/chat-questions-card"
import { ChatStatsRow } from "~/components/dashboard/chat/chat-stats-row"
import { RelatedPageNote } from "~/components/dashboard/chat/related-page-note"
import { PageBody, PageHeading } from "~/components/dashboard/dashboard-header"
import { CHAT_PAGE_DESCRIPTION, ProjectChatSkeleton } from "~/components/dashboard/skeletons/chat-skeletons"
import { Button } from "~/components/ui/button"
import { useIsFirstLoad } from "~/lib/dashboard/use-first-load"
import { docsChatGapsQueryOptions, docsChatOverviewQueryOptions, docsChatQuestionsQueryOptions } from "~/lib/queries/docs-chat"

/**
 * The project's AI assistant page: usage, the monthly cap, content gaps and
 * recent questions. How the assistant answers is in Site settings › AI
 * assistant, per branch.
 */
export function ProjectChatPage({ projectId }: { projectId: string }) {
  const overviewQuery = useQuery(docsChatOverviewQueryOptions(projectId))
  const gapsQuery = useQuery(docsChatGapsQueryOptions(projectId))
  // The questions card reads this query too: the page shows every card at once.
  const questionsQuery = useQuery(docsChatQuestionsQueryOptions(projectId, "all"))
  const isFirstLoad = useIsFirstLoad([overviewQuery, gapsQuery, questionsQuery])
  if (isFirstLoad) return <ProjectChatSkeleton />

  const overview = overviewQuery.data
  if (!overview) {
    return (
      <PageBody className="max-w-4xl">
        <PageHeading label="Project" title="AI assistant" description={CHAT_PAGE_DESCRIPTION} />
        <p className="text-sm text-destructive">The chat usage could not load. Reload the page to try again.</p>
      </PageBody>
    )
  }

  return (
    <PageBody className="max-w-4xl">
      <PageHeading label="Project" title="AI assistant" description={CHAT_PAGE_DESCRIPTION} />
      <section className="flex flex-col gap-4">
        <RelatedPageNote
          action={
            <Button asChild variant="outline" size="sm">
              <Link to="/dashboard/projects/$projectId/site/ai-assistant" params={{ projectId }}>
                <Settings2 className="size-4" />
                Open AI assistant settings
              </Link>
            </Button>
          }
        >
          To turn the assistant on or off, or to change its name, welcome message, starter questions, instructions and rules, go to Site
          settings › AI assistant. Those settings belong to each branch and go live when you publish.
        </RelatedPageNote>
        {!overview.available ? (
          <Notice>
            The AI assistant is not answering on published sites yet. Readers who open the chat see search results instead. Turn on
            "Chat with the docs" in Site settings › AI assistant now, and answers start when Doxa turns the assistant on.
          </Notice>
        ) : null}
        <ChatStatsRow overview={overview} />
        <ChatCapCard projectId={projectId} overview={overview} />
        {overview.questionsLogged ? (
          <>
            <ChatGapsCard projectId={projectId} gaps={gapsQuery.data?.items ?? []} />
            <ChatQuestionsCard projectId={projectId} />
          </>
        ) : (
          <Notice>Doxa does not store readers' questions yet, so content gaps and recent questions are empty. The counts above still update.</Notice>
        )}
      </section>
    </PageBody>
  )
}

/** A tinted note, as the review strip draws it. */
function Notice({ children }: { children: ReactNode }) {
  return <p className="rounded-md bg-muted px-4 py-3 text-sm text-muted-foreground">{children}</p>
}
