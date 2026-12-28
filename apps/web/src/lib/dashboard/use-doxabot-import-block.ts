import { useQuery } from "@tanstack/react-query"

import { projectDoxabotQueryOptions } from "~/lib/queries/dashboard"

/**
 * True for a site that a docs import made. Doxabot would rewrite the imported
 * pages, so the API refuses a generation there. The answer comes with the
 * project shell request, so it costs no request of its own. False
 * while it loads, and outside a project.
 */
export function useIsDoxabotBlockedByImport(projectId: string | null): boolean {
  const { data } = useQuery({ ...projectDoxabotQueryOptions(projectId ?? ""), enabled: projectId !== null })
  return data?.available === false && data.unavailableReason === "import_not_adopted"
}
