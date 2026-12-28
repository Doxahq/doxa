import { useId, useState } from "react"
import { ChevronDown } from "lucide-react"

import { McpConnectCard } from "~/components/dashboard/new-project/mcp-connect-card"
import { MAIN_CLIENTS } from "~/lib/mcp/clients"
import { cn } from "~/lib/utils"

/** One logo per client maker: Claude Code and Claude share theirs. */
const CLIENT_LOGOS = [...new Set(MAIN_CLIENTS.flatMap((client) => (client.logo ? [client.logo] : [])))].slice(0, 4)

/**
 * The MCP setup of the new project page, closed at first, so that project
 * creation stays the one clear task of the page. A click opens the setup
 * under the toggle.
 */
export function AgentConnectToggle() {
  const [isOpen, setIsOpen] = useState(false)
  const panelId = useId()
  return (
    <section aria-label="Work from your AI agent" className="flex flex-col gap-3">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={() => setIsOpen((open) => !open)}
        className={cn(
          "flex w-full items-center gap-4 rounded-lg border px-5 py-4 text-left transition-colors hover:bg-card",
          isOpen ? "border-border-strong bg-card" : "border-border",
        )}
      >
        <span aria-hidden="true" className="flex shrink-0">
          {CLIENT_LOGOS.map((logo, index) => (
            <span
              key={logo}
              className={cn(
                "flex size-6 items-center justify-center rounded-full border border-border bg-surface-hover",
                index > 0 && "-ml-1.5",
              )}
            >
              <img src={logo} alt="" width={14} height={14} className="block" />
            </span>
          ))}
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
            Work from your AI agent
            <span className="inline-flex h-[18px] items-center rounded-sm border border-primary/35 bg-primary-wash px-1.5 font-mono text-[9.5px] font-medium tracking-[0.14em] text-primary-text">
              MCP
            </span>
          </span>
          <span className="text-[13px] leading-5 text-muted-foreground">
            Connect Doxa to Claude Code, Cursor or another client. Your agent can then create the project for you.
          </span>
        </span>
        <span className="ml-auto inline-flex h-[30px] shrink-0 items-center gap-1.5 rounded-md border border-border px-2.5 text-[13px] font-medium whitespace-nowrap text-foreground">
          {isOpen ? "Hide setup" : "Show setup"}
          <ChevronDown aria-hidden="true" className={cn("size-3.5 transition-transform", isOpen && "rotate-180")} />
        </span>
      </button>
      <div id={panelId} hidden={!isOpen}>
        {isOpen ? <McpConnectCard showHeading={false} /> : null}
      </div>
    </section>
  )
}
