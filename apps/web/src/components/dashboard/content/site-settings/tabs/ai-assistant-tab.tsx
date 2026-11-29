import { Link } from "@tanstack/react-router"
import { ChartNoAxesColumn } from "lucide-react"

import { RelatedPageNote } from "~/components/dashboard/chat/related-page-note"
import { useSiteSettingsContext } from "~/components/dashboard/content/site-settings/site-settings-context"
import { AiAssistantSection } from "~/components/dashboard/content/site-settings/tabs/ai-assistant-section"
import { Button } from "~/components/ui/button"

/**
 * The AI assistant page: the docs chat settings (`features.ai`) of the branch.
 * Usage, the monthly cap and content gaps are on the project's AI assistant page.
 */
export function AiAssistantTab() {
  const { projectId, state } = useSiteSettingsContext()
  // The chat searches only cloud search, so the plan that allows it allows chat.
  const chatAllowed = state.searchPolicy.allowedProviders.some((provider) => provider === "typesense")
  return (
    <div className="space-y-8">
      <RelatedPageNote
        action={
          <Button asChild variant="outline" size="sm">
            <Link to="/dashboard/projects/$projectId/chat" params={{ projectId }}>
              <ChartNoAxesColumn className="size-4" />
              View usage and questions
            </Link>
          </Button>
        }
      >
        These settings belong to this branch and go live when you publish. Usage, the monthly credit cap and the questions your docs do not
        answer are on the project's AI assistant page.
      </RelatedPageNote>
      <AiAssistantSection
        ai={state.config.features.ai}
        chatAllowed={chatAllowed}
        onChange={(recipe) =>
          state.update((current) => ({ ...current, features: { ...current.features, ai: recipe(current.features.ai) } }))
        }
      />
    </div>
  )
}
