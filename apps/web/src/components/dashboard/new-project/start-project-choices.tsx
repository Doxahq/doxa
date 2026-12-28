import { useId, type ReactNode } from "react"
import { DOCS_IMPORT_TOOLS } from "@doxahq/contracts/docs-import"
import { ArrowRight, FileInput, Github, Plus } from "lucide-react"

import { ImportToolMark } from "~/components/docs-import/import-tool-mark"
import { Badge } from "~/components/ui/badge"
import type { AiGenerationAccess } from "~/lib/dashboard/ai-access"
import { cn } from "~/lib/utils"

/**
 * The three ways to start a project, as three equal cards: import existing
 * docs, generate them from a repository, or start from scratch. Each card
 * says when to use it, and a click anywhere on it opens its dialog.
 *
 * `access` says whether the account can generate. A Free account (no AI)
 * sees a PRO tag on "Generate from a repository"; the page opens the Pro
 * trial dialog, which says why, when it is clicked. While the plan loads, that
 * card holds its place and is not a button yet.
 */
export function StartProjectChoices({
  access,
  onImportDocs,
  onGenerateFromRepository,
  onCreateProject,
}: {
  access: AiGenerationAccess
  onImportDocs: () => void
  onGenerateFromRepository: () => void
  onCreateProject: () => void
}) {
  return (
    // The main area, not the window, decides: the sidebar takes part of the window.
    <div className="@container">
      <div className="grid gap-5 @4xl:grid-cols-3 @4xl:gap-6">
        <ChoiceCard
          art={<ImportArt />}
          title="Import existing docs"
          description="Move your GitBook or Mintlify docs. Every page, image and URL comes with them."
          bestWhen="Best when your docs live on another tool today."
          action={
            <>
              <FileInput aria-hidden="true" />
              Import docs
            </>
          }
          onClick={onImportDocs}
        />
        <ChoiceCard
          art={<RepositoryArt />}
          title="Generate from a repository"
          // The dialog says why; the tag only marks the plan, so it stays out of the card's name.
          titleTag={
            access.kind === "needs_pro" ? (
              <Badge aria-hidden="true" className="px-1.5 py-0 leading-4">
                Pro
              </Badge>
            ) : null
          }
          description="Doxabot reads your code on GitHub and writes your first docs."
          bestWhen="Best when you have code and no docs yet."
          action={
            <>
              <Github aria-hidden="true" />
              Connect GitHub
            </>
          }
          isPrimary
          isPending={access.kind === "loading"}
          onClick={onGenerateFromRepository}
        />
        <ChoiceCard
          art={<ScratchArt />}
          title="Start from scratch"
          description="Begin with the starter docs or an empty site, then write in the editor."
          bestWhen="Best when you want to write the docs yourself."
          action={
            <>
              <Plus aria-hidden="true" />
              Create project
            </>
          }
          onClick={onCreateProject}
        />
      </div>
    </div>
  )
}

/**
 * One way to start. The whole card is the button: its name is the title, and
 * the description and the "Best when" line describe it.
 */
function ChoiceCard({
  art,
  title,
  titleTag = null,
  description,
  bestWhen,
  action,
  isPrimary = false,
  isPending = false,
  onClick,
}: {
  art: ReactNode
  title: string
  titleTag?: ReactNode
  description: string
  bestWhen: string
  action: ReactNode
  isPrimary?: boolean
  isPending?: boolean
  onClick: () => void
}) {
  const id = useId()
  const titleId = `${id}-title`
  const descriptionId = `${id}-description`
  const content = (
    <>
      <span
        aria-hidden="true"
        className="flex h-[168px] w-full shrink-0 items-center justify-center rounded-md border border-divider bg-background @xl:@max-4xl:h-auto @xl:@max-4xl:min-h-[168px] @xl:@max-4xl:w-[240px]"
      >
        {art}
      </span>
      <span className="flex flex-1 flex-col gap-5">
        <span className="flex flex-col gap-2">
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span id={titleId} className="text-[17px] leading-6 font-semibold text-foreground">
              {title}
            </span>
            {titleTag}
          </span>
          <span id={descriptionId} className="flex flex-col gap-3">
            <span className="text-sm leading-[22px] text-muted-foreground">{description}</span>
            <span className="text-[13px] leading-5 text-label">{bestWhen}</span>
          </span>
        </span>
        {/* It looks like a button, and the card is the button. */}
        <span
          aria-hidden="true"
          className={cn(
            "mt-auto inline-flex h-9 items-center gap-2 self-start rounded-md px-3.5 text-sm font-medium [&_svg]:size-4 [&_svg]:shrink-0",
            isPrimary ? "bg-primary text-primary-foreground" : "border border-border bg-background text-foreground",
          )}
        >
          {action}
        </span>
      </span>
    </>
  )
  // Until the plan is known, the card holds its place and is no button yet, so nothing opens the wrong dialog.
  if (isPending) {
    return (
      <div aria-busy="true" className={CARD_CLASS}>
        {content}
      </div>
    )
  }
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onClick={onClick}
      className={cn(CARD_CLASS, "transition-colors hover:border-border-strong hover:bg-surface-hover")}
    >
      {content}
    </button>
  )
}

/** A column in the three-card row. In one column, from a medium width, the picture sits beside the text. */
const CARD_CLASS =
  "group flex h-full flex-col gap-6 rounded-lg border border-border bg-card p-6 text-left @xl:@max-4xl:flex-row @xl:@max-4xl:items-stretch"

/** The marks of the docs tools: the ready ones, then the coming ones, dimmed. */
function ImportArt() {
  const ready = DOCS_IMPORT_TOOLS.filter((info) => info.state === "ready")
  const soon = DOCS_IMPORT_TOOLS.filter((info) => info.state === "soon")
  return (
    <span className="flex flex-col items-center gap-2.5">
      <span className="flex gap-2">
        {ready.map((info) => (
          <ToolTile key={info.tool} tool={info.tool} />
        ))}
      </span>
      <span className="flex gap-2 opacity-55">
        {soon.map((info) => (
          <ToolTile key={info.tool} tool={info.tool} />
        ))}
      </span>
    </span>
  )
}

function ToolTile({ tool }: { tool: (typeof DOCS_IMPORT_TOOLS)[number]["tool"] }) {
  return (
    <span className="flex size-9 items-center justify-center rounded-md border border-border bg-surface-hover">
      <ImportToolMark tool={tool} className="size-[18px] text-foreground" />
    </span>
  )
}

/** A repository that turns into a page of docs. */
function RepositoryArt() {
  return (
    <span className="flex items-center gap-3.5">
      <span className="flex size-11 items-center justify-center rounded-lg border border-border bg-surface-hover text-foreground">
        <Github className="size-[22px]" strokeWidth={1.75} />
      </span>
      <ArrowRight className="size-[18px] text-label" strokeWidth={1.75} />
      <span className="flex w-[88px] flex-col gap-[7px] rounded-md border border-border bg-card p-3">
        <span className="h-1.5 w-[70%] rounded-full bg-border-strong" />
        <span className="h-[5px] w-full rounded-full bg-border" />
        <span className="h-[5px] w-[85%] rounded-full bg-border" />
        <span className="h-[5px] w-[60%] rounded-full bg-primary/45" />
      </span>
    </span>
  )
}

/** A small docs site with a blank page to fill. */
function ScratchArt() {
  return (
    <span className="flex h-[92px] w-[150px] overflow-hidden rounded-md border border-border bg-card">
      <span className="flex w-[38px] flex-col gap-1.5 border-r border-divider px-[7px] py-2.5">
        <span className="h-1 w-[80%] rounded-full bg-border-strong" />
        <span className="h-1 w-[60%] rounded-full bg-border" />
        <span className="h-1 w-[70%] rounded-full bg-border" />
      </span>
      <span className="flex flex-1 p-2.5">
        <span className="flex flex-1 items-center justify-center rounded-sm border border-dashed border-border-strong text-label">
          <Plus className="size-4" strokeWidth={1.75} />
        </span>
      </span>
    </span>
  )
}
