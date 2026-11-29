import type {
  DocsChatGapsResponse,
  DocsChatOverview,
  DocsChatQuestionOutcome,
  DocsChatQuestionsResponse,
  UpdateDocsChatSettingsInput,
} from "@doxahq/contracts/docs-chat-dashboard"

import { apiFetch } from "~/lib/platform-api"

function chatPath(projectId: string, path = ""): string {
  return `/projects/${encodeURIComponent(projectId)}/docs-chat${path}`
}

export function getDocsChatOverview(projectId: string): Promise<DocsChatOverview> {
  return apiFetch<DocsChatOverview>(chatPath(projectId))
}

export function getDocsChatGaps(projectId: string): Promise<DocsChatGapsResponse> {
  return apiFetch<DocsChatGapsResponse>(chatPath(projectId, "/gaps"))
}

export function getDocsChatQuestions(
  projectId: string,
  /** `before` is the `nextBefore` of the previous page. */
  filter: { outcome?: DocsChatQuestionOutcome; before?: string } = {},
): Promise<DocsChatQuestionsResponse> {
  const search = new URLSearchParams()
  if (filter.outcome) search.set("outcome", filter.outcome)
  if (filter.before) search.set("before", filter.before)
  const query = search.size > 0 ? `?${search}` : ""
  return apiFetch<DocsChatQuestionsResponse>(chatPath(projectId, `/questions${query}`))
}

/** Fails with 403 without `billing.manage`. */
export function updateDocsChatSettings(projectId: string, input: UpdateDocsChatSettingsInput): Promise<{ monthlyCreditCap: number }> {
  return apiFetch<{ monthlyCreditCap: number }>(chatPath(projectId, "/settings"), { method: "PUT", json: input })
}
