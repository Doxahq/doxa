import type { DocsChatQuestionOutcome } from "@doxahq/contracts/docs-chat-dashboard"
import { queryOptions } from "@tanstack/react-query"

import { getDocsChatGaps, getDocsChatOverview, getDocsChatQuestions } from "~/lib/docs-chat-api"
import { dashboardQueryKeys } from "~/lib/queries/dashboard"

/** Under the project key, so a project-wide invalidation refreshes the AI assistant page too. */
export const docsChatQueryKeys = {
  all: (projectId: string) => [...dashboardQueryKeys.project(projectId), "docs-chat"] as const,
  overview: (projectId: string) => [...docsChatQueryKeys.all(projectId), "overview"] as const,
  gaps: (projectId: string) => [...docsChatQueryKeys.all(projectId), "gaps"] as const,
  questions: (projectId: string, outcome: DocsChatQuestionOutcome | "all") =>
    [...docsChatQueryKeys.all(projectId), "questions", outcome] as const,
}

/** New questions arrive all the time; a minute old is fresh enough for this page. */
const CHAT_STALE_MS = 60_000

export function docsChatOverviewQueryOptions(projectId: string) {
  return queryOptions({
    queryKey: docsChatQueryKeys.overview(projectId),
    queryFn: () => getDocsChatOverview(projectId),
    staleTime: CHAT_STALE_MS,
  })
}

export function docsChatGapsQueryOptions(projectId: string) {
  return queryOptions({
    queryKey: docsChatQueryKeys.gaps(projectId),
    queryFn: () => getDocsChatGaps(projectId),
    staleTime: CHAT_STALE_MS,
  })
}

export function docsChatQuestionsQueryOptions(projectId: string, outcome: DocsChatQuestionOutcome | "all") {
  return queryOptions({
    queryKey: docsChatQueryKeys.questions(projectId, outcome),
    queryFn: () => getDocsChatQuestions(projectId, outcome === "all" ? {} : { outcome }),
    staleTime: CHAT_STALE_MS,
  })
}
