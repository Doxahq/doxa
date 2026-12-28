import { isRecord, readString } from "../../text";
import { navigationPages, type NavigationEntry } from "./navigation";

/**
 * The lists of menu parts that a Mintlify page can show collapsed: the page
 * expands only the tab, anchor, dropdown, product, version or menu item that
 * holds it, and shows each other one as a stub with its first page.
 */
const PART_LISTS = ["tabs", "anchors", "dropdowns", "products", "versions", "menu", "languages"] as const;
const PART_NAMES = ["tab", "anchor", "dropdown", "product", "version", "item", "language"] as const;
const MAX_DEPTH = 12;

/** One step from the menu root to a part: `global`, or the list, the name of the part and which one of that name it is. */
type PartStep = { list: "global" } | { list: (typeof PART_LISTS)[number]; name: string; occurrence: number };

export interface CollapsedPart {
  path: readonly PartStep[];
  /** A stable key of the path, to try each part once. */
  key: string;
  /** The one page that the stub shows: reading it gives the part in full. */
  firstHref: string;
}

/** Parts that hold one page and no other part. A real part of one page looks the same, so it is read once too. */
export function collapsedParts(nav: NavigationEntry): CollapsedPart[] {
  const parts: CollapsedPart[] = [];
  const visit = (entry: NavigationEntry, path: PartStep[], depth: number): void => {
    if (depth > MAX_DEPTH) return;
    if (isRecord(entry.global)) visit(entry.global, [...path, { list: "global" }], depth + 1);
    for (const list of PART_LISTS) {
      const items = entry[list];
      if (!Array.isArray(items)) continue;
      const seen = new Map<string, number>();
      for (const [index, item] of items.entries()) {
        if (!isRecord(item)) continue;
        const name = partName(item, index);
        const occurrence = seen.get(name) ?? 0;
        seen.set(name, occurrence + 1);
        const step: PartStep = { list, name, occurrence };
        const pages = [...navigationPages(item).keys()];
        if (pages.length === 1 && !hasParts(item)) parts.push({ path: [...path, step], key: keyOf([...path, step]), firstHref: pages[0]! });
        else visit(item, [...path, step], depth + 1);
      }
    }
  };
  visit(nav, [], 0);
  return parts;
}

/** The part at `path`, or undefined when this menu has no such part. */
export function partAt(nav: NavigationEntry, path: readonly PartStep[]): NavigationEntry | undefined {
  let entry: NavigationEntry | undefined = nav;
  for (const step of path) {
    if (!entry) return undefined;
    entry = step.list === "global" ? recordOrUndefined(entry.global) : findStep(entry, step);
  }
  return entry;
}

/** The menu with the part at `path` replaced. The order of every list stays. */
export function withPart(nav: NavigationEntry, path: readonly PartStep[], part: NavigationEntry): NavigationEntry {
  const [step, ...rest] = path;
  if (!step) return part;
  if (step.list === "global") {
    return isRecord(nav.global) ? { ...nav, global: withPart(nav.global, rest, part) } : nav;
  }
  const items = nav[step.list];
  if (!Array.isArray(items)) return nav;
  const target = findStep(nav, step);
  const replaced = items.map((item) => (item === target && isRecord(item) ? withPart(item, rest, part) : item));
  return Object.fromEntries(Object.entries(nav).map(([key, value]) => [key, key === step.list ? replaced : value]));
}

function findStep(entry: NavigationEntry, step: Extract<PartStep, { name: string }>): NavigationEntry | undefined {
  const items = entry[step.list];
  if (!Array.isArray(items)) return undefined;
  let occurrence = 0;
  for (const [index, item] of items.entries()) {
    if (!isRecord(item) || partName(item, index) !== step.name) continue;
    if (occurrence === step.occurrence) return item;
    occurrence += 1;
  }
  return undefined;
}

function partName(entry: NavigationEntry, index: number): string {
  return PART_NAMES.map((key) => readString(entry[key])).find(Boolean) ?? `#${index}`;
}

function hasParts(entry: NavigationEntry): boolean {
  return PART_LISTS.some((list) => Array.isArray(entry[list])) || isRecord(entry.global);
}

function recordOrUndefined(value: unknown): NavigationEntry | undefined {
  return isRecord(value) ? value : undefined;
}

function keyOf(path: readonly PartStep[]): string {
  return JSON.stringify(path);
}
