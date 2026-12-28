/**
 * The nesting of a docs navigation list.
 *
 * `settings/documents*.json` is a flat list of headings, pages and spacers. An
 * optional `depth` gives the nesting, so a reader that ignores it still shows
 * the same pages in the same order. See "Navigation Depth" in
 * `docs/current/docs-artifact-compatibility.md`.
 *
 * Everything here works with the *level* of a node: a page has its depth as
 * its level, and a heading sits one level above the nodes it holds, so a
 * top-level heading has level -1. The nodes below a node are then the nodes
 * after it with a higher level, for headings and parent pages alike.
 *
 * This module has no dependencies, because the renderer's browser code uses it.
 */

/** The deepest `depth` of a page or a heading. */
export const DOCS_NAV_MAX_DEPTH = 5;

/** A node of the list, as far as the nesting needs it. */
export interface NavTreeNode {
  heading?: string;
  href?: string;
  spacer?: true;
  depth?: number;
}

export interface NavTreeItem<T> {
  node: T;
  /** The position of the node in the flat list. */
  index: number;
  children: NavTreeItem<T>[];
}

/** Where a node goes in a list, and the level it gets there. */
export interface NavPosition {
  index: number;
  level: number;
}

/** The depth of a node, 0 without a usable value. */
export function navNodeDepth(node: unknown): number {
  const depth = isObject(node) ? Reflect.get(node, "depth") : undefined;
  return typeof depth === "number" && Number.isInteger(depth) && depth > 0
    ? Math.min(depth, DOCS_NAV_MAX_DEPTH)
    : 0;
}

export function isNavHeading(node: unknown): boolean {
  return (
    isObject(node) &&
    typeof Reflect.get(node, "heading") === "string" &&
    typeof Reflect.get(node, "href") !== "string"
  );
}

function isNavSpacer(node: unknown): boolean {
  return isObject(node) && Reflect.get(node, "spacer") === true;
}

/**
 * The level of every node. A spacer has the level of the node after it, so it
 * never belongs to a branch that ends there.
 */
export function navLevels(nodes: readonly unknown[]): number[] {
  const levels: number[] = new Array<number>(nodes.length);
  let next = -1;
  for (let index = nodes.length - 1; index >= 0; index -= 1) {
    const node = nodes[index];
    if (!isNavSpacer(node)) {
      next = isNavHeading(node) ? navNodeDepth(node) - 1 : navNodeDepth(node);
    }
    levels[index] = next;
  }
  return levels;
}

/** The index of the node that holds each node, or null at the top. */
export function navParents(nodes: readonly unknown[]): (number | null)[] {
  const levels = navLevels(nodes);
  const open: number[] = [];
  return nodes.map((node, index) => {
    while (open.length > 0 && levels[open.at(-1)!]! >= levels[index]!) {
      open.pop();
    }
    const parent = open.at(-1) ?? null;
    if (!isNavSpacer(node)) open.push(index);
    return parent;
  });
}

/** The indexes of the nodes that hold a node, from the nearest to the top. */
export function navAncestors(
  parents: readonly (number | null)[],
  index: number,
): number[] {
  const ancestors: number[] = [];
  let parent = parents[index] ?? null;
  while (parent !== null) {
    ancestors.push(parent);
    parent = parents[parent] ?? null;
  }
  return ancestors;
}

/** The index of the nearest heading over each node, or null without one. */
export function navGroups(nodes: readonly unknown[]): (number | null)[] {
  const groups: (number | null)[] = [];
  for (const parent of navParents(nodes)) {
    groups.push(
      parent === null || isNavHeading(nodes[parent])
        ? parent
        : (groups[parent] ?? null),
    );
  }
  return groups;
}

/** The list as a tree. Spacers have no children. */
export function buildNavTree<T>(nodes: readonly T[]): NavTreeItem<T>[] {
  const roots: NavTreeItem<T>[] = [];
  const items: NavTreeItem<T>[] = [];
  navParents(nodes).forEach((parent, index) => {
    const item: NavTreeItem<T> = { node: nodes[index]!, index, children: [] };
    items.push(item);
    (parent === null ? roots : items[parent]!.children).push(item);
  });
  return roots;
}

/**
 * The list with gaps in the nesting closed: each node sits exactly one level
 * below the node that holds it. Every other field stays as it is.
 */
export function normalizeNavDepths<T>(nodes: readonly T[]): T[] {
  const levels = navLevels(nodes);
  const fixed: number[] = [];
  return navParents(nodes).map((parent, index) => {
    const node = nodes[index]!;
    const level =
      parent === null ? Math.min(levels[index]!, 0) : fixed[parent]! + 1;
    fixed.push(level);
    return isNavSpacer(node) ? node : withLevel(node, level);
  });
}

/** The index after the last node below `index`. */
export function navBranchEnd(nodes: readonly unknown[], index: number): number {
  const levels = navLevels(nodes);
  let end = index + 1;
  while (end < nodes.length && levels[end]! > levels[index]!) end += 1;
  return end;
}

/**
 * The index after the last node that goes with `index` when it moves or is
 * deleted. A top-level group also owns the spacers up to the next group.
 */
export function navOwnedEnd(nodes: readonly unknown[], index: number): number {
  let end = navBranchEnd(nodes, index);
  if (isNavHeading(nodes[index]) && navNodeDepth(nodes[index]) === 0) {
    while (end < nodes.length && isNavSpacer(nodes[end])) end += 1;
  }
  return end;
}

/** Takes a node and everything below it out of a list. */
export function cutNavBranch<T>(
  nodes: readonly T[],
  index: number,
): { rest: T[]; branch: T[] } {
  const end = navOwnedEnd(nodes, index);
  return {
    rest: [...nodes.slice(0, index), ...nodes.slice(end)],
    branch: nodes.slice(index, end),
  };
}

/** Takes one page out of a list. The nodes below it move up one level. */
export function removeNavPage<T>(nodes: readonly T[], index: number): T[] {
  const end = navBranchEnd(nodes, index);
  const levels = navLevels(nodes);
  const lifted = nodes
    .slice(index + 1, end)
    .map((node, offset) =>
      isNavSpacer(node) ? node : withLevel(node, levels[index + 1 + offset]! - 1),
    );
  return [...nodes.slice(0, index), ...lifted, ...nodes.slice(end)];
}

/** The end of a group, or of the pages above the first group for null. */
export function navGroupEnd(
  nodes: readonly unknown[],
  headingIndex: number | null,
): NavPosition {
  if (headingIndex !== null) {
    return {
      index: navBranchEnd(nodes, headingIndex),
      level: navNodeDepth(nodes[headingIndex]),
    };
  }
  const levels = navLevels(nodes);
  const first = nodes.findIndex((_node, index) => levels[index]! < 0);
  return { index: first < 0 ? nodes.length : first, level: 0 };
}

/** The place right before a node, as its sibling. */
export function navPlaceBefore(
  nodes: readonly unknown[],
  index: number,
): NavPosition {
  return { index, level: navLevels(nodes)[index]! };
}

/**
 * Puts a branch into a list. Its first node gets the level of `position`, and
 * the nodes below it keep their place under it. Null when that nests a node
 * deeper than the format allows.
 */
export function insertNavBranch<T>(
  nodes: readonly T[],
  branch: readonly T[],
  position: NavPosition,
): T[] | null {
  const levels = navLevels(branch);
  const shift = position.level - (levels[0] ?? 0);
  const placed: T[] = [];
  for (const [index, node] of branch.entries()) {
    if (isNavSpacer(node)) {
      placed.push(node);
      continue;
    }
    const level = levels[index]! + shift;
    const depth = isNavHeading(node) ? level + 1 : level;
    if (depth > DOCS_NAV_MAX_DEPTH) return null;
    placed.push(withLevel(node, level));
  }
  return [
    ...nodes.slice(0, position.index),
    ...placed,
    ...nodes.slice(position.index),
  ];
}

function withLevel<T>(node: T, level: number): T {
  if (!isObject(node)) return node;
  const depth = isNavHeading(node) ? level + 1 : level;
  const current: unknown = Reflect.get(node, "depth");
  if (depth === 0 ? current === undefined : current === depth) return node;
  const { depth: _replaced, ...rest } = node as T & { depth?: unknown };
  return (depth === 0 ? rest : { ...rest, depth }) as T;
}

function isObject(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}
