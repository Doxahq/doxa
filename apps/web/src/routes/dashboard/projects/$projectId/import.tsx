import { createFileRoute } from "@tanstack/react-router"

import { ProjectImportPage } from "~/components/dashboard/import/project-import-page"
import { dashboardPendingView } from "~/components/dashboard/pending-view"
import { projectPagePending } from "~/components/dashboard/route-pending"
import { startProjectPrefetch } from "~/lib/dashboard/project-route-prefetch"

export const Route = createFileRoute("/dashboard/projects/$projectId/import")({
  ...projectPagePending,
  // Starts the page's requests while its code loads, then waits for the code only.
  // A hover preload runs it each time: TanStack Query decides what is fresh.
  preloadStaleTime: 0,
  loader: (ctx) => {
    startProjectPrefetch(ctx.context.queryClient, "import", ctx.params)
    return projectPagePending.loader(ctx)
  },
  pendingComponent: dashboardPendingView("projectImport"),
  component: ProjectImportRoute,
})

function ProjectImportRoute() {
  const { projectId } = Route.useParams()
  return <ProjectImportPage projectId={projectId} />
}
