import { ChevronDown } from "lucide-react"

import { WORKSPACE_MENU_WIDTH_PX, WorkspaceSwitchItems } from "~/components/dashboard/shell/workspace-menu"
import { WorkspaceTile } from "~/components/dashboard/shell/workspace-tile"
import { Button } from "~/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "~/components/ui/dropdown-menu"
import { useWorkspace } from "~/lib/dashboard/workspace-context"

/**
 * "Creating in [CO] Coder One" in the top bar of the new project page: the
 * workspace that will own the project. A click opens the list of workspaces
 * right under the button. A person with only the personal workspace has
 * nothing to choose, so it draws nothing.
 */
export function NewProjectWorkspaceButton() {
  const { current, workspaces } = useWorkspace()
  if (!current || workspaces.length < 2) return null

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          aria-label={`Creating in ${current.name}. Change workspace`}
          className="group data-[state=open]:bg-overlay"
        >
          <span className="text-muted-foreground">Creating in</span>
          <WorkspaceTile workspace={current} className="size-5 text-[9px]" />
          <span className="max-w-40 truncate">{current.name}</span>
          <ChevronDown
            aria-hidden="true"
            className="text-muted-foreground transition-[rotate] duration-150 ease-out group-data-[state=open]:rotate-180"
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={6} style={{ width: WORKSPACE_MENU_WIDTH_PX }}>
        <WorkspaceSwitchItems />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
