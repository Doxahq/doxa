import type {
  DocsContentNavigationSectionDto,
  DocsContentPageDto,
} from "@doxahq/contracts"
import {
  navigationEntriesFromGroups,
  type DocsNavigationEntry,
} from "@doxahq/contracts/docs-navigation-groups"
import {
  buildNavTree,
  cutNavBranch,
  type NavTreeItem,
} from "@doxahq/contracts/docs-navigation-tree"

import type {
  ContentTreeGroup,
  ContentTreeSection,
} from "~/lib/dashboard/content-navigation"

/** A row of a section, with the rows below it. */
export type ContentTreeNode =
  | {
      kind: "group"
      /** The key that opens and closes the branch. */
      expandId: string
      group: ContentTreeGroup & { heading: string; groupIndex: number }
      children: ContentTreeNode[]
    }
  | {
      kind: "page"
      expandId: string
      page: DocsContentPageDto
      /** The nearest group. Its heading is null for a page above every group. */
      group: ContentTreeGroup
      children: ContentTreeNode[]
    }

/**
 * The rows of a section as a tree. Without nesting that is the pages above
 * the first group, then each group with its pages.
 */
export function contentTreeNodes(section: ContentTreeSection): ContentTreeNode[] {
  const pages = new Map<string, { page: DocsContentPageDto; group: ContentTreeGroup }>()
  const groups = new Map<number, ContentTreeGroup>()
  for (const group of section.groups) {
    // A group that goes on after a nested one is listed twice.
    if (group.groupIndex !== null && !groups.has(group.groupIndex)) groups.set(group.groupIndex, group)
    for (const page of group.pages) pages.set(page.href, { page, group })
  }

  const toNode = ({ node, children }: NavTreeItem<DocsNavigationEntry>): ContentTreeNode[] => {
    const nested = children.flatMap(toNode)
    if ("href" in node) {
      const placed = pages.get(node.href)
      return placed
        ? [{ kind: "page", expandId: pageExpandId(node.href), ...placed, children: nested }]
        : nested
    }
    const { heading, groupIndex } = node
    const group = groups.get(groupIndex)
    return group
      ? [{ kind: "group", expandId: group.id, group: { ...group, heading, groupIndex }, children: nested }]
      : nested
  }

  const entries = navigationEntriesFromGroups(
    section.groups.map(({ pages: groupPages, ...group }) => ({
      ...group,
      hrefs: groupPages.map((page) => page.href),
    })),
  )
  return buildNavTree(entries).flatMap(toNode)
}

/** The key that opens the child pages of a page. */
export function pageExpandId(href: string): string {
  return `page:${href}`
}

/** Every page in some rows, at any depth, in order. */
export function contentNodePages(nodes: readonly ContentTreeNode[]): DocsContentPageDto[] {
  return nodes.flatMap((node) => [
    ...(node.kind === "page" ? [node.page] : []),
    ...contentNodePages(node.children),
  ])
}

/** Every page in a group, its nested groups included. */
export function contentGroupPages(
  section: ContentTreeSection,
  groupIndex: number | null,
): DocsContentPageDto[] {
  const node = findNode(
    contentTreeNodes(section),
    (candidate) => candidate.kind === "group" && candidate.group.groupIndex === groupIndex,
  )
  return node ? contentNodePages([node]) : []
}

/** A page with every page below it. */
export function contentPageBranch(section: ContentTreeSection, href: string): DocsContentPageDto[] {
  const node = findNode(
    contentTreeNodes(section),
    (candidate) => candidate.kind === "page" && candidate.page.href === href,
  )
  return node ? contentNodePages([node]) : []
}

function findNode(
  nodes: readonly ContentTreeNode[],
  matches: (node: ContentTreeNode) => boolean,
): ContentTreeNode | null {
  for (const node of nodes) {
    const found = matches(node) ? node : findNode(node.children, matches)
    if (found) return found
  }
  return null
}

/** The keys of every row that must be open to show a page. */
export function pageAncestorExpandIds(
  tree: readonly ContentTreeSection[],
  href: string | null,
): string[] {
  const find = (nodes: readonly ContentTreeNode[]): string[] | null => {
    for (const node of nodes) {
      if (node.kind === "page" && node.page.href === href) return []
      const nested = find(node.children)
      if (nested) return [node.expandId, ...nested]
    }
    return null
  }
  if (href === null) return []
  for (const section of tree) {
    const ids = find(contentTreeNodes(section))
    if (ids) return [section.slug, ...ids]
  }
  return []
}

/** The hrefs that move or go with a group, its nested groups included. */
export function groupBranchHrefs(
  section: DocsContentNavigationSectionDto | undefined,
  groupIndex: number,
): string[] {
  return branchHrefs(section, (entry) => "heading" in entry && entry.groupIndex === groupIndex)
}

/** The hrefs that move with a page: its own, and those of its child pages. */
export function pageBranchHrefs(
  section: DocsContentNavigationSectionDto | undefined,
  href: string,
): string[] {
  return branchHrefs(section, (entry) => "href" in entry && entry.href === href)
}

function branchHrefs(
  section: DocsContentNavigationSectionDto | undefined,
  isRoot: (entry: DocsNavigationEntry) => boolean,
): string[] {
  const entries = navigationEntriesFromGroups(section?.groups ?? [])
  const index = entries.findIndex(isRoot)
  if (index < 0) return []
  return cutNavBranch(entries, index).branch.flatMap((entry) => ("href" in entry ? [entry.href] : []))
}
