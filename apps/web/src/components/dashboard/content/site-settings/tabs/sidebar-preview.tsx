import { Fragment, useId, useState, type ReactNode } from "react"
import { BookOpen, ChevronDown, ChevronRight, Rocket, type LucideIcon } from "lucide-react"
import {
  SIDEBAR_HEADING_BUTTON_CLASS,
  SIDEBAR_PAGE_ACTIVE_CLASS,
  sidebarGroupClass,
  sidebarHeadingClass,
  sidebarHeadingIconClass,
  sidebarListClass,
  sidebarPageClass,
} from "@doxahq/docs-prose"
import type { ResolvedTheme, SidebarStyle } from "@doxahq/site-config"

import { SiteCanvas } from "~/components/dashboard/content/site-canvas"
import { SegmentedControl } from "~/components/dashboard/content/site-settings/fields/controls"
import { hasLightMode, useCanvasMode, type CanvasMode } from "~/lib/dashboard/site-canvas"
import { cn } from "~/lib/utils"

export interface SampleGroup {
  heading: string
  icon: LucideIcon
  pages: readonly string[]
}

/** The menu that the sidebar pictures draw: neutral docs with one open page. */
export const SAMPLE_GROUPS: readonly SampleGroup[] = [
  { heading: "Getting started", icon: Rocket, pages: ["Introduction", "Quickstart", "Installation"] },
  { heading: "Guides", icon: BookOpen, pages: ["Configuration", "Deployment"] },
]

const OPEN_PAGE = "Quickstart"

/** The groups that are collapsed, and the action that collapses or expands one. */
interface GroupToggle {
  collapsed: ReadonlySet<string>
  onToggle: (heading: string) => void
}

/**
 * A docs sidebar drawn with the class names of the docs renderer, so it looks
 * like the published sidebar. With `toggle`, group headings are buttons that
 * collapse their pages. The page rows are not links, so they have no hover.
 */
export function SidebarSample({
  style,
  groups = SAMPLE_GROUPS,
  toggle,
}: {
  style: SidebarStyle
  groups?: readonly SampleGroup[]
  toggle?: GroupToggle
}) {
  return (
    <div className={sidebarListClass(style)}>
      {groups.map((group, index) => {
        const groupClass = sidebarGroupClass(style, index === 0 ? "first" : "after-pages")
        const pages = group.pages.map((page) => <SamplePage key={page} page={page} style={style} />)
        if (toggle) {
          return (
            <CollapsibleSampleGroup
              key={group.heading}
              group={group}
              style={style}
              className={groupClass}
              collapsed={toggle.collapsed.has(group.heading)}
              onToggle={() => toggle.onToggle(group.heading)}
            >
              {pages}
            </CollapsibleSampleGroup>
          )
        }
        return (
          <Fragment key={group.heading}>
            <div className={groupClass}>
              <div className={sidebarHeadingClass(style)}>
                <HeadingLabel group={group} style={style} />
              </div>
            </div>
            {pages}
          </Fragment>
        )
      })}
    </div>
  )
}

function HeadingLabel({ group, style }: { group: SampleGroup; style: SidebarStyle }) {
  const Icon = group.icon
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Icon aria-hidden="true" className={sidebarHeadingIconClass(style)} />
      <span className="min-w-0 truncate">{group.heading}</span>
    </span>
  )
}

function SamplePage({ page, style }: { page: string; style: SidebarStyle }) {
  return (
    <div className={cn(sidebarPageClass(style), page === OPEN_PAGE && SIDEBAR_PAGE_ACTIVE_CLASS)}>
      <span className="min-w-0 truncate">{page}</span>
    </div>
  )
}

/** A group whose heading collapses its pages, as on a site with collapsible groups. */
function CollapsibleSampleGroup({
  group,
  style,
  className,
  collapsed,
  onToggle,
  children,
}: {
  group: SampleGroup
  style: SidebarStyle
  className: string
  collapsed: boolean
  onToggle: () => void
  children: ReactNode
}) {
  const pagesId = useId()
  const Chevron = collapsed ? ChevronRight : ChevronDown
  return (
    <div className={cn(sidebarListClass(style), className)}>
      <button
        type="button"
        aria-expanded={!collapsed}
        aria-controls={pagesId}
        onClick={onToggle}
        className={cn(sidebarHeadingClass(style), SIDEBAR_HEADING_BUTTON_CLASS)}
      >
        <HeadingLabel group={group} style={style} />
        {/* As on the site: an open group shows its chevron on hover or focus only. */}
        <Chevron
          aria-hidden="true"
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground transition-opacity",
            !collapsed && "opacity-0 group-hover/heading:opacity-100 group-focus-visible/heading:opacity-100",
          )}
        />
      </button>
      <div
        id={pagesId}
        inert={collapsed}
        className={cn(
          "grid transition-[grid-template-rows] duration-200 ease-out",
          collapsed ? "grid-rows-[0fr]" : "grid-rows-[1fr]",
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <div className={sidebarListClass(style)}>{children}</div>
        </div>
      </div>
    </div>
  )
}

/** The sidebar picture of an option card: one group, drawn small on the page color. */
export function SidebarOptionPicture({ style }: { style: SidebarStyle }) {
  return (
    <span className="block rounded-md bg-background px-1.5 py-2.5 text-foreground">
      <SidebarSample style={style} groups={SAMPLE_GROUPS.slice(0, 1)} />
    </span>
  )
}

const MODE_OPTIONS: readonly { value: CanvasMode; label: string }[] = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
]

/**
 * The sidebar of the site with its own theme, beside the start of a page.
 * With collapsible groups, the headings collapse their pages here too.
 */
export function SidebarPreview({
  theme,
  style,
  collapsibleGroups,
}: {
  theme: ResolvedTheme
  style: SidebarStyle
  collapsibleGroups: boolean
}) {
  const [mode, setMode] = useCanvasMode(theme)
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <span className="font-mono text-[10px] tracking-[0.14em] text-muted-foreground uppercase">Preview</span>
        {hasLightMode(theme) ? (
          <SegmentedControl label="Preview mode" value={mode} options={MODE_OPTIONS} onValueChange={setMode} />
        ) : (
          <span className="text-xs text-muted-foreground">This theme is dark only.</span>
        )}
      </div>
      <div role="group" aria-label={`Sidebar preview, ${mode} mode`}>
        <SiteCanvas theme={theme} mode={mode} className="overflow-hidden rounded-lg border border-border">
          <div className="flex gap-8 p-5">
            {/* Both menus share one grid cell. The hidden one keeps every group
                open, so the preview keeps its height when a group closes. */}
            <div className="grid w-56 shrink-0">
              <div aria-hidden="true" inert className="invisible col-start-1 row-start-1">
                <SidebarSample style={style} />
              </div>
              <div className="col-start-1 row-start-1">
                <PreviewMenu key={String(collapsibleGroups)} style={style} collapsible={collapsibleGroups} />
              </div>
            </div>
            <div className="hidden min-w-0 flex-1 pt-1.5 sm:block">
              <p className="text-xs font-medium text-primary">Getting started</p>
              <p className="mt-1 text-xl font-semibold tracking-tight text-foreground">Quickstart</p>
              <p className="mt-2 max-w-sm text-sm leading-6 text-foreground/80">
                Install the package, then call init() once when your app starts.
              </p>
            </div>
          </div>
        </SiteCanvas>
      </div>
    </div>
  )
}

/** The visible preview menu. It starts with every group open, as the site does. */
function PreviewMenu({ style, collapsible }: { style: SidebarStyle; collapsible: boolean }) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set())
  const onToggle = (heading: string) => setCollapsed((current) => toggleMember(current, heading))
  return <SidebarSample style={style} toggle={collapsible ? { collapsed, onToggle } : undefined} />
}

function toggleMember(set: ReadonlySet<string>, member: string): ReadonlySet<string> {
  const next = new Set(set)
  if (!next.delete(member)) next.add(member)
  return next
}
