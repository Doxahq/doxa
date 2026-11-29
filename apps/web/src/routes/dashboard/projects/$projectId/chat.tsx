import { createFileRoute } from "@tanstack/react-router"

import { ProjectChatPage } from "~/components/dashboard/chat/project-chat-page"
import { dashboardPendingView } from "~/components/dashboard/pending-view"
import { projectPagePending } from "~/components/dashboard/route-pending"
import { startProjectPrefetch } from "~/lib/dashboard/project-route-prefetch"

export const Route = createFileRoute("/dashboard/projects/$projectId/chat")({
  ...projectPagePending,
  // Starts the page's requests while its code loads, then waits for the code only.
  preloadStaleTime: 0,
  loader: (ctx) => {
    startProjectPrefetch(ctx.context.queryClient, "chat", ctx.params)
    return projectPagePending.loader(ctx)
  },
  pendingComponent: dashboardPendingView("projectChat"),
  component: ProjectChatRoute,
})

function ProjectChatRoute() {
  const { projectId } = Route.useParams()
  return <ProjectChatPage projectId={projectId} />
}
