import type {
  DocsContentEdit,
  DocsContentNavigationSectionDto,
  DocsContentOverviewDto,
} from "@doxahq/contracts"

import {
  groupsFromNavigationEntries,
  navigationEntriesFromGroups,
  type DocsNavigationEntry,
} from "@doxahq/contracts/docs-navigation-groups"
import {
  cutNavBranch,
  insertNavBranch,
  navGroupEnd,
  navPlaceBefore,
  type NavPosition,
} from "@doxahq/contracts/docs-navigation-tree"

import type { ContentTreeSection } from "~/lib/dashboard/content-navigation"
import {
  contentTreeNodes,
  groupBranchHrefs,
  pageBranchHrefs,
  type ContentTreeNode,
} from "~/lib/dashboard/content-tree-nodes"

export type ContentMoveEdit = Extract<DocsContentEdit, { type: `move_${string}` }>

/** The synthetic section that collects pages the published navigation omits. */
const ORPHAN_SECTION_SLUG = "__other"

interface ContentDragRowBase {
  id: string
  sectionSlug: string
  /** The row that holds this row: the id of a section, a group or a page. */
  containerId: string
  /** Indent level used by the live row and its drag preview. */
  depth: number
  /** What the drag overlay and the drop preview call this row. */
  label: string
  /** False for a row the published navigation does not own. */
  canDrag: boolean
  /** False for a row that cannot receive a drop. */
  canDrop: boolean
}

/**
 * A row of the tree. A row that can hold other rows also carries `expandId`,
 * the key that opens and closes its branch.
 */
export type ContentDragRow =
  | (ContentDragRowBase & { kind: "section"; expandId: string })
  | (ContentDragRowBase & { kind: "group"; groupIndex: number; expandId: string })
  | (ContentDragRowBase & {
      kind: "page"
      /** The nearest group, for a child page too. */
      groupIndex: number | null
      href: string
      /** Only on a page with child pages. */
      expandId?: string
    })

/** Which half of the target row the pointer is over. */
export type ContentDropPlacement = "before" | "after"

/**
 * The line that marks where the dragged row lands.
 *
 * It is drawn on the edge of one visible row, so showing it moves no other
 * row. A preview that opens a gap pushes the rows under the pointer away, the
 * target changes, and the gap jumps: the line never does.
 */
export interface ContentDropIndicator {
  /** The row the line is drawn on. */
  rowId: string
  edge: "top" | "bottom"
  /**
   * Indent level of the line.
   *
   * A line at the wrong depth names the wrong parent. The levels match the
   * row scale: a section, then a group or an ungrouped page, then a page
   * inside a group, then what nests below that.
   */
  depth: number
}

export interface ContentDropPlan {
  /** Null when the drop leaves the row where it is. */
  edit: ContentMoveEdit | null
  /** Null when there is nothing to show: the row would not move. */
  indicator: ContentDropIndicator | null
}

export function rootContainerId(): string {
  return "root"
}

export function sectionContainerId(slug: string): string {
  return `section:${slug}`
}

export function groupContainerId(groupId: string): string {
  return `group:${groupId}`
}

export function sectionRowId(slug: string): string {
  return `section:${slug}`
}

export function groupRowId(groupId: string): string {
  return `group:${groupId}`
}

export function pageRowId(href: string): string {
  return `page:${href}`
}

/**
 * The visible rows of the tree, in display order.
 *
 * A collapsed branch contributes no rows. A hidden element has no layout box,
 * so a collision test measures it at the origin and picks it as the target of
 * a drop the user cannot see.
 */
export function flattenContentTree(
  tree: readonly ContentTreeSection[],
  expandedIds: ReadonlySet<string>,
): ContentDragRow[] {
  const rows: ContentDragRow[] = []

  for (const section of tree) {
    // An unplaced page can move into a real section. Nothing can move into the
    // synthetic section that holds it, because no artifact describes it.
    const isOrphan = section.slug === ORPHAN_SECTION_SLUG
    rows.push({
      id: sectionRowId(section.slug),
      kind: "section",
      expandId: section.slug,
      sectionSlug: section.slug,
      containerId: rootContainerId(),
      depth: 0,
      label: section.label,
      canDrag: !isOrphan,
      canDrop: !isOrphan,
    })
    if (!expandedIds.has(section.slug)) continue

    const addRows = (nodes: readonly ContentTreeNode[], containerId: string, depth: number) => {
      for (const node of nodes) {
        const base = { sectionSlug: section.slug, containerId, depth, canDrop: !isOrphan }
        const row: ContentDragRow =
          node.kind === "group"
            ? {
                ...base,
                id: groupRowId(node.group.id),
                kind: "group",
                expandId: node.expandId,
                label: node.group.heading,
                groupIndex: node.group.groupIndex,
                canDrag: !isOrphan,
              }
            : {
                ...base,
                id: pageRowId(node.page.href),
                kind: "page",
                ...(node.children.length > 0 ? { expandId: node.expandId } : {}),
                label: node.page.title,
                groupIndex: node.group.groupIndex,
                href: node.page.href,
                canDrag: true,
              }
        rows.push(row)
        if (expandedIds.has(node.expandId)) addRows(node.children, row.id, depth + 1)
      }
    }
    addRows(contentTreeNodes(section), sectionContainerId(section.slug), 1)
  }

  return rows
}

/** The move a drop describes, or null when it is not allowed or moves nothing. */
export function resolveContentDrop(
  rows: readonly ContentDragRow[],
  activeId: string,
  overId: string,
  placement: ContentDropPlacement,
): ContentMoveEdit | null {
  return planContentDrop(rows, activeId, overId, placement)?.edit ?? null
}

/** The line that shows where the dragged row lands, or null for no line. */
export function resolveDropIndicator(
  rows: readonly ContentDragRow[],
  activeId: string,
  overId: string,
  placement: ContentDropPlacement,
): ContentDropIndicator | null {
  return planContentDrop(rows, activeId, overId, placement)?.indicator ?? null
}

/** A row's vertical span, measured once when a drag starts. */
export interface ContentRowBox {
  id: string
  top: number
  bottom: number
}

/**
 * The row under the pointer, and which half of it, read from the rows as they
 * were when the drag started. The drop line has no height, so the rows never
 * move during a drag and the measured positions stay true. Above the first row
 * or below the last, the nearest row answers.
 */
export function pointerTarget(
  boxes: readonly ContentRowBox[],
  pointerY: number,
): { overId: string; placement: ContentDropPlacement } | null {
  if (boxes.length === 0) return null
  const first = boxes[0]
  const last = boxes[boxes.length - 1]
  if (pointerY < first.top) return { overId: first.id, placement: "before" }
  if (pointerY >= last.bottom) return { overId: last.id, placement: "after" }
  const box = boxes.find((candidate) => pointerY < candidate.bottom)
  if (!box) return null
  return { overId: box.id, placement: pointerY < (box.top + box.bottom) / 2 ? "before" : "after" }
}

/** How long a dragged row rests on a closed branch before the branch opens. */
export const SPRING_OPEN_DELAY_MS = 350

/**
 * The closed branch a dragged row opens by resting on its header, or null.
 *
 * A branch opens only when it holds places the dragged row can land in. A
 * page lands inside a section, a group or a parent page, so it opens all of
 * them. A group lands among groups, so it opens a section, never a group. A
 * section lands only between sections, so it opens nothing. A branch that
 * takes no drop stays closed.
 */
export function springOpenTarget(
  rows: readonly ContentDragRow[],
  activeId: string,
  overId: string,
  expandedIds: ReadonlySet<string>,
): string | null {
  const active = rows.find((row) => row.id === activeId)
  const over = rows.find((row) => row.id === overId)
  if (!active || !over?.expandId || !over.canDrop) return null
  const opens = active.kind === "page" || (active.kind === "group" && over.kind === "section")
  if (!opens) return null
  return expandedIds.has(over.expandId) ? null : over.expandId
}

/**
 * The branches that hold the place a move lands in: its section, and every
 * group and parent page around it. They are open after the drop, so the moved
 * row stays in view.
 */
export function destinationExpandIds(
  rows: readonly ContentDragRow[],
  edit: ContentMoveEdit,
): string[] {
  if (edit.type === "move_section") return []
  if (edit.type === "move_group") {
    const next = findGroupRow(rows, edit.toSectionSlug, edit.beforeGroupIndex)
    return next ? expandIdsAround(rows, next) : [edit.toSectionSlug]
  }
  const next = rows.find((row) => row.kind === "page" && row.href === edit.beforeHref)
  if (next) return expandIdsAround(rows, next)
  const group = findGroupRow(rows, edit.toSectionSlug, edit.toGroupIndex)
  return group ? [...expandIdsAround(rows, group), group.expandId] : [edit.toSectionSlug]
}

/** The keys of the rows that hold a row, from its section down. */
function expandIdsAround(rows: readonly ContentDragRow[], row: ContentDragRow): string[] {
  const container = containerRow(rows, row)
  if (!container?.expandId) return []
  return [...expandIdsAround(rows, container), container.expandId]
}

/**
 * The drop that moves a row one place up or down, for Alt+Arrow on a focused
 * row. Nearby rows are tried in order, and the first drop that really moves
 * the row wins: the first page of a group moves up out of it, and a group
 * moves down past the whole next group.
 */
export function keyboardMoveTarget(
  rows: readonly ContentDragRow[],
  activeId: string,
  direction: "up" | "down",
): { overId: string; placement: ContentDropPlacement } | null {
  const index = rows.findIndex((row) => row.id === activeId)
  if (index < 0) return null
  const candidates: { overId: string; placement: ContentDropPlacement }[] = []
  if (direction === "up") {
    // The row just above: before it. Past it (a header of the row's own
    // group), the nearest slot is after the next row up.
    for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
      const id = rows[cursor].id
      if (cursor === index - 1) candidates.push({ overId: id, placement: "before" }, { overId: id, placement: "after" })
      else candidates.push({ overId: id, placement: "after" }, { overId: id, placement: "before" })
    }
  } else {
    for (let cursor = branchEndIndex(rows, index) + 1; cursor < rows.length; cursor += 1) {
      candidates.push({ overId: rows[cursor].id, placement: "after" }, { overId: rows[cursor].id, placement: "before" })
    }
  }
  return candidates.find((candidate) => planContentDrop(rows, activeId, candidate.overId, candidate.placement)?.edit) ?? null
}

/** A drop that leaves the row where it is: no request, no line. */
const STAY: ContentDropPlan = { edit: null, indicator: null }

/**
 * Resolves one drop to a move and to the line that previews it.
 *
 * The pointer decides the side: over the upper half of a row the dragged row
 * lands before it, over the lower half after it. The line is built from the
 * same result as the move, so it always marks the place the row lands.
 */
export function planContentDrop(
  rows: readonly ContentDragRow[],
  activeId: string,
  overId: string,
  placement: ContentDropPlacement,
): ContentDropPlan | null {
  const activeIndex = rows.findIndex((row) => row.id === activeId)
  const overIndex = rows.findIndex((row) => row.id === overId)
  if (activeIndex < 0 || overIndex < 0) return null

  const active = rows[activeIndex]
  const over = rows[overIndex]
  if (!active.canDrag) return null
  if (activeId === overId) return STAY
  if (!over.canDrop) return null
  if (isInsideBranch(rows, activeIndex, overIndex)) return null

  if (active.kind === "section") return planSectionDrop(rows, active, over, placement)
  if (active.kind === "group") return planGroupDrop(rows, active, over, placement)
  return planPageDrop(rows, active, over, placement)
}

function planSectionDrop(
  rows: readonly ContentDragRow[],
  active: ContentDragRow,
  over: ContentDragRow,
  placement: ContentDropPlacement,
): ContentDropPlan | null {
  const sections = rows.filter((row) => row.kind === "section" && row.canDrag)
  const others = sections.filter((row) => row.id !== active.id)
  const position = others.findIndex((row) => row.sectionSlug === over.sectionSlug)
  if (position < 0) return null
  const target = others[position]

  // Over a row inside another section's branch, the section lands after it.
  const after = over.kind !== "section" || placement === "after"
  const beforeSlug = after ? (others[position + 1]?.sectionSlug ?? null) : target.sectionSlug

  const currentNext = sections[sections.findIndex((row) => row.id === active.id) + 1]?.sectionSlug ?? null
  if (beforeSlug === currentNext) return STAY

  return {
    edit: { type: "move_section", slug: active.sectionSlug, beforeSlug },
    indicator: after
      ? { rowId: rows[branchEndIndex(rows, rows.indexOf(target))].id, edge: "bottom", depth: 0 }
      : { rowId: target.id, edge: "top", depth: 0 },
  }
}

function planGroupDrop(
  rows: readonly ContentDragRow[],
  active: GroupRow,
  over: ContentDragRow,
  placement: ContentDropPlacement,
): ContentDropPlan | null {
  const target = over.kind === "group" ? over : enclosingGroupRow(rows, over)
  // Over one of the target group's pages, the group lands after that group.
  // Over a section header, or an ungrouped page, it goes last in the section.
  const next =
    target && over.kind === "group" && placement === "before"
      ? target
      : target
        ? nextSibling(rows, target, active, isGroupRow)
        : null
  const place = placeOfRow(rows, active, over.sectionSlug, next, sectionRowId(over.sectionSlug))
  if (!place || (target && next !== target && follows(rows, target, active))) return STAY
  return {
    edit: {
      type: "move_group",
      sectionSlug: active.sectionSlug,
      groupIndex: active.groupIndex,
      toSectionSlug: over.sectionSlug,
      beforeGroupIndex: next?.groupIndex ?? null,
    },
    indicator: over === next ? { rowId: over.id, edge: "top", depth: over.depth } : place,
  }
}

function planPageDrop(
  rows: readonly ContentDragRow[],
  active: PageRow,
  over: ContentDragRow,
  placement: ContentDropPlacement,
): ContentDropPlan | null {
  const groupIndex = over.kind === "section" ? null : over.groupIndex
  const next =
    over.kind === "section"
      ? // On a section header, a page joins the pages that have no group, after
        // the last of them.
        null
      : over.kind === "group"
        ? // On a group header, a page lands before the first page of the group.
          (rows.find(
            (row): row is PageRow => isPageRow(row) && row.containerId === over.id && row.id !== active.id,
          ) ?? null)
        : placement === "before"
          ? over
          : nextSibling(rows, over, active, isPageRow)
  const group = findGroupRow(rows, over.sectionSlug, groupIndex)
  const place = placeOfRow(rows, active, over.sectionSlug, next, group?.id ?? sectionRowId(over.sectionSlug))
  const isHere =
    over.kind === "group"
      ? rows[rows.indexOf(over) + 1] === active
      : over.kind === "page" && next !== over && follows(rows, over, active)
  if (!place || isHere) return STAY
  return {
    edit: {
      type: "move_page",
      href: active.href,
      toSectionSlug: over.sectionSlug,
      toGroupIndex: groupIndex,
      beforeHref: next?.href ?? null,
    },
    indicator: over === next ? { rowId: over.id, edge: "top", depth: over.depth } : place,
  }
}

/** True when `active` is already the row right after `row` in its container. */
function follows(rows: readonly ContentDragRow[], row: ContentDragRow, active: ContentDragRow): boolean {
  return (
    rows[branchEndIndex(rows, rows.indexOf(row)) + 1] === active && active.containerId === row.containerId
  )
}

/**
 * The next row of the same kind in the container of `row`: the anchor of an
 * "after" drop, because the server removes the dragged row before it inserts
 * it. After the last child page of a page, or the last group in a group, a
 * move has no anchor. The row then lands one level up, after the container.
 */
function nextSibling<Row extends GroupRow | PageRow>(
  rows: readonly ContentDragRow[],
  row: Row,
  active: ContentDragRow,
  isKind: (candidate: ContentDragRow) => candidate is Row,
): Row | null {
  const next = rows
    .slice(rows.indexOf(row) + 1)
    .find(
      (candidate): candidate is Row =>
        isKind(candidate) && candidate.containerId === row.containerId && candidate.id !== active.id,
    )
  if (next) return next
  const container = containerRow(rows, row)
  return container && isKind(container) ? nextSibling(rows, container, active, isKind) : null
}

/**
 * The line for a drop before `next`, or at the end of `endId` without one.
 * Null when the row is already there.
 */
function placeOfRow(
  rows: readonly ContentDragRow[],
  active: GroupRow | PageRow,
  sectionSlug: string,
  next: GroupRow | PageRow | null,
  endId: string,
): ContentDropIndicator | null {
  const activeEnd = branchEndIndex(rows, rows.indexOf(active))
  const nextIndex = next ? rows.indexOf(next) : endOfContainer(rows, sectionSlug, endId, active.kind) + 1
  const depth = next?.depth ?? (rows.find((row) => row.id === endId)?.depth ?? 0) + 1
  if (nextIndex === activeEnd + 1 && depth === active.depth) return null

  return { rowId: rows[nextIndex - 1].id, edge: "bottom", depth }
}

/** The last row before the end of a section or a group, for a dropped row. */
function endOfContainer(
  rows: readonly ContentDragRow[],
  sectionSlug: string,
  endId: string,
  kind: ContentDragRow["kind"],
): number {
  const index = rows.findIndex((row) => row.id === endId)
  const end = branchEndIndex(rows, index)
  if (kind === "group" || endId !== sectionRowId(sectionSlug)) return end
  // The pages without a group end where the first group starts.
  const firstGroup = rows.findIndex((row) => row.kind === "group" && row.sectionSlug === sectionSlug)
  return firstGroup < 0 ? end : firstGroup - 1
}

/** True when the target row sits inside the branch the dragged row owns. */
function isInsideBranch(
  rows: readonly ContentDragRow[],
  activeIndex: number,
  overIndex: number,
): boolean {
  return overIndex > activeIndex && overIndex <= branchEndIndex(rows, activeIndex)
}

/** The last row that belongs to the branch this row owns. */
function branchEndIndex(rows: readonly ContentDragRow[], index: number): number {
  let end = index
  while (end + 1 < rows.length && rows[end + 1].depth > rows[index].depth) end += 1
  return end
}

type GroupRow = Extract<ContentDragRow, { kind: "group" }>
type PageRow = Extract<ContentDragRow, { kind: "page" }>

const isGroupRow = (row: ContentDragRow): row is GroupRow => row.kind === "group"
const isPageRow = (row: ContentDragRow): row is PageRow => row.kind === "page"

/** The row that holds a row, or undefined for a section. */
function containerRow(
  rows: readonly ContentDragRow[],
  row: ContentDragRow,
): ContentDragRow | undefined {
  return rows.find((candidate) => candidate.id === row.containerId)
}

function findGroupRow(
  rows: readonly ContentDragRow[],
  sectionSlug: string,
  groupIndex: number | null,
): GroupRow | undefined {
  if (groupIndex === null) return undefined
  return rows.find(
    (row): row is GroupRow =>
      isGroupRow(row) && row.sectionSlug === sectionSlug && row.groupIndex === groupIndex,
  )
}

function enclosingGroupRow(
  rows: readonly ContentDragRow[],
  row: ContentDragRow,
): GroupRow | undefined {
  return isPageRow(row) ? findGroupRow(rows, row.sectionSlug, row.groupIndex) : undefined
}

/**
 * Predicts the navigation one move produces.
 *
 * The prediction stops a dropped row from jumping back to its old place while
 * the request runs. Every move is deterministic from the overview returned by
 * the content API, including group renumbering and section URL prefixes.
 */
export function applyOptimisticMove(
  overview: DocsContentOverviewDto,
  edit: ContentMoveEdit,
): DocsContentOverviewDto | null {
  if (edit.type === "move_section") {
    const moved = overview.navigation.find((section) => section.slug === edit.slug)
    if (!moved) return null

    const rest = overview.navigation.filter((section) => section.slug !== edit.slug)
    const at =
      edit.beforeSlug === null
        ? rest.length
        : rest.findIndex((section) => section.slug === edit.beforeSlug)
    if (at < 0) return null

    return { ...overview, navigation: [...rest.slice(0, at), moved, ...rest.slice(at)] }
  }

  return applyOptimisticBranchMove(overview, edit)
}

/** Moves a group or a page with everything below it, as the server does. */
function applyOptimisticBranchMove(
  overview: DocsContentOverviewDto,
  edit: Extract<ContentMoveEdit, { type: "move_group" | "move_page" }>,
): DocsContentOverviewDto | null {
  const sourceSection =
    edit.type === "move_group"
      ? overview.navigation.find((section) => section.slug === edit.sectionSlug)
      : findPageLocation(overview.navigation, edit.href)?.section
  const targetSection = overview.navigation.find((section) => section.slug === edit.toSectionSlug)
  if (!sourceSection || !targetSection) return null

  const isSameSection = sourceSection === targetSection
  const source = navigationEntriesFromGroups(sourceSection.groups)
  const movedIndex =
    edit.type === "move_group" ? groupEntryIndex(source, edit.groupIndex) : pageEntryIndex(source, edit.href)
  if (movedIndex < 0) return null

  const { rest, branch } = cutNavBranch(source, movedIndex)
  const target = isSameSection ? rest : navigationEntriesFromGroups(targetSection.groups)
  const position = movePosition(target, edit)
  if (!position) return null

  const hrefChanges = new Map<string, string>()
  const moved = branch.map((entry) => {
    if (isSameSection || !("href" in entry)) return entry
    const href = moveHref(entry.href, sourceSection, targetSection)
    hrefChanges.set(entry.href, href)
    return { ...entry, href }
  })
  const placed = insertNavBranch(target, moved, position)
  if (!placed) return null

  return {
    ...overview,
    navigation: overview.navigation.map((section) =>
      section === targetSection
        ? { ...section, groups: groupsFromNavigationEntries(renumberGroups(placed)) }
        : section === sourceSection
          ? { ...section, groups: groupsFromNavigationEntries(renumberGroups(rest)) }
          : section,
    ),
    pages: rewriteMovedPages(overview.pages, hrefChanges),
  }
}

/** Where a move lands, or null when its anchor is not there. */
function movePosition(
  entries: readonly DocsNavigationEntry[],
  edit: Extract<ContentMoveEdit, { type: "move_group" | "move_page" }>,
): NavPosition | null {
  if (edit.type === "move_group") {
    if (edit.beforeGroupIndex === null) return { index: entries.length, level: -1 }
    const index = groupEntryIndex(entries, edit.beforeGroupIndex)
    return index < 0 ? null : navPlaceBefore(entries, index)
  }
  if (edit.beforeHref !== null) {
    const index = pageEntryIndex(entries, edit.beforeHref)
    return index < 0 ? null : navPlaceBefore(entries, index)
  }
  if (edit.toGroupIndex === null) return navGroupEnd(entries, null)
  const index = groupEntryIndex(entries, edit.toGroupIndex)
  return index < 0 ? null : navGroupEnd(entries, index)
}

function groupEntryIndex(entries: readonly DocsNavigationEntry[], groupIndex: number): number {
  return entries.findIndex((entry) => "heading" in entry && entry.groupIndex === groupIndex)
}

function pageEntryIndex(entries: readonly DocsNavigationEntry[], href: string): number {
  return entries.findIndex((entry) => "href" in entry && entry.href === href)
}

function renumberGroups(entries: readonly DocsNavigationEntry[]): DocsNavigationEntry[] {
  let groupIndex = 0
  return entries.map((entry) => {
    if (!("heading" in entry)) return entry
    const numbered = { ...entry, groupIndex }
    groupIndex += 1
    return numbered
  })
}

function findPageLocation(
  navigation: readonly DocsContentNavigationSectionDto[],
  href: string,
): { section: DocsContentNavigationSectionDto; groupIndex: number | null } | null {
  for (const section of navigation) {
    const group = section.groups.find((candidate) => candidate.hrefs.includes(href))
    if (group) return { section, groupIndex: group.groupIndex }
  }
  return null
}

function rewriteMovedPages(
  pages: DocsContentOverviewDto["pages"],
  hrefChanges: ReadonlyMap<string, string>,
): DocsContentOverviewDto["pages"] {
  if (hrefChanges.size === 0) return pages
  return pages.map((page) => {
    const href = hrefChanges.get(page.href)
    return href ? { ...page, href, sourcePath: sourcePathForHref(href) } : page
  })
}

/** The source path the server stores a page under. Mirrors the docs engine rule. */
export function sourcePathForHref(href: string): string {
  const normalized = href.replace(/^\/+/, "").replace(/\/+$/, "")
  return normalized ? `source/${normalized}/index.mdx` : "source/index.mdx"
}

type ContentHrefSection =
  | ContentTreeSection
  | DocsContentNavigationSectionDto

/**
 * The href of a page after a move to another section. A page below its section
 * path takes the path of the target section. A page of an imported tab that
 * does not sit below its section path keeps its address: the navigation, not
 * the path, puts it in a section.
 */
export function moveHref(
  href: string,
  source: ContentHrefSection,
  target: ContentHrefSection,
): string {
  const sourcePrefix = pageHrefPrefix(source, href)
  if (!source.isDefault && !sourcePrefix) return href
  const slug = sourcePrefix
    ? href.replace(new RegExp(`^/${escapeRegExp(sourcePrefix)}/?`), "")
    : href.replace(/^\//, "")
  const targetPrefix = sectionHrefPrefix(target)
  return `/${[targetPrefix, slug].filter(Boolean).join("/")}`
}

/**
 * The path before the slug of a new page in a section. The default section
 * owns the site root, so its prefix is empty.
 */
export function sectionHrefPrefix(section: Pick<ContentHrefSection, "slug" | "isDefault">): string {
  return section.isDefault ? "" : section.slug
}

/**
 * The path before the slug of one page: the section path when the page sits
 * below it, else empty. An imported tab can hold pages below other paths.
 */
export function pageHrefPrefix(section: Pick<ContentHrefSection, "slug" | "isDefault">, href: string): string {
  const prefix = sectionHrefPrefix(section)
  return prefix && (href === `/${prefix}` || href.startsWith(`/${prefix}/`)) ? prefix : ""
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/** True when a move changes the href of the selected editor buffer. */
export function movesAcrossSections(
  edit: ContentMoveEdit,
  selectedHref: string | null,
  navigation: readonly DocsContentNavigationSectionDto[],
): boolean {
  if (!selectedHref || edit.type === "move_section") return false

  if (edit.type === "move_page") {
    const source = findPageLocation(navigation, edit.href)?.section
    return (
      source !== undefined &&
      source.slug !== edit.toSectionSlug &&
      pageBranchHrefs(source, edit.href).includes(selectedHref)
    )
  }

  if (edit.sectionSlug === edit.toSectionSlug) return false
  const source = navigation.find((section) => section.slug === edit.sectionSlug)
  return groupBranchHrefs(source, edit.groupIndex).includes(selectedHref)
}
