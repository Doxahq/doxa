import { isRecord, readString } from "../../text";

/** Lists of menus and pages in the Mintlify navigation. */
const LISTS = ["tabs", "groups", "pages", "anchors", "dropdowns", "menu", "products", "versions", "languages"] as const;
/** The keys that name a menu, also one that only opens a link. A page entry has none of them; it can name its `version`. */
const MENU_NAMES = ["tab", "group", "anchor", "dropdown", "item", "product"] as const;
const MAX_DEPTH = 16;
const MAX_ENTRIES = 50_000;

export type NavigationEntry = Record<string, unknown>;

/** A page of the menu: `{ title, href }`. */
export function isPageEntry(entry: NavigationEntry): boolean {
  return typeof entry.href === "string" && !MENU_NAMES.some((key) => key in entry) && !LISTS.some((key) => Array.isArray(entry[key]));
}

export interface PickedNavigation {
  nav: NavigationEntry;
  /** The languages that the site has and the reader does not copy. */
  otherLanguages: string[];
}

/**
 * The navigation with one language: the default one, else English, else the
 * first. The manifest lists the pages of the other languages only in part,
 * so the reader cannot copy them.
 */
export function pickLanguage(nav: NavigationEntry): PickedNavigation {
  const otherLanguages: string[] = [];
  const visit = (entry: NavigationEntry, depth: number): NavigationEntry => {
    if (depth > MAX_DEPTH) return {};
    const pairs = Object.entries(entry).map(([key, value]): [string, unknown] => {
      if (key === "global" && isRecord(value)) return [key, visit(value, depth + 1)];
      if (!Array.isArray(value) || !(LISTS as readonly string[]).includes(key)) return [key, value];
      let items = value.filter(isRecord);
      if (key === "languages" && items.length > 1) {
        const picked = items.find((item) => item.default === true) ?? items.find((item) => item.language === "en") ?? items[0]!;
        otherLanguages.push(...items.filter((item) => item !== picked).map((item) => readString(item.language) ?? "?"));
        items = [picked];
      }
      return [key, items.map((item) => visit(item, depth + 1))];
    });
    return Object.fromEntries(pairs);
  };
  return { nav: visit(nav, 0), otherLanguages };
}

/**
 * The pages of the menu, in menu order, each once: the href and the title
 * that the menu shows. Group pages (`root`) count too.
 */
export function navigationPages(nav: NavigationEntry): Map<string, string | undefined> {
  const pages = new Map<string, string | undefined>();
  let entries = 0;
  const visit = (entry: NavigationEntry, depth: number): void => {
    entries += 1;
    if (depth > MAX_DEPTH || entries > MAX_ENTRIES) return;
    if (isPageEntry(entry)) {
      const href = readString(entry.href);
      if (href?.startsWith("/") && !href.startsWith("//") && !pages.has(href)) pages.set(href, readString(entry.sidebarTitle) ?? readString(entry.title));
      return;
    }
    if (isRecord(entry.root)) visit(entry.root, depth + 1);
    if (isRecord(entry.global)) visit(entry.global, depth + 1);
    for (const key of LISTS) {
      const list = entry[key];
      if (Array.isArray(list)) for (const item of list) if (isRecord(item)) visit(item, depth + 1);
    }
  };
  visit(nav, 0);
  return pages;
}

/**
 * The `navigation` of `docs.json`: each page entry becomes its file path, as
 * the repository writes it. `pathOf` gives the path of a page href, or null
 * for a page that the reader did not copy: the menu then leaves it out.
 */
export function repositoryNavigation(nav: NavigationEntry, pathOf: (href: string) => string | null, link: (href: string) => string): NavigationEntry {
  let entries = 0;
  const visit = (entry: NavigationEntry, depth: number): unknown => {
    entries += 1;
    if (depth > MAX_DEPTH || entries > MAX_ENTRIES) return null;
    if (isPageEntry(entry)) {
      const href = readString(entry.href) ?? "";
      return href.startsWith("/") && !href.startsWith("//") ? pathOf(href) : href || null;
    }
    const pairs = Object.entries(entry).flatMap(([key, value]): [string, unknown][] => {
      if ((LISTS as readonly string[]).includes(key) && Array.isArray(value)) {
        return [[key, value.flatMap((item) => (isRecord(item) ? [visit(item, depth + 1)] : typeof item === "string" ? [item] : [])).filter((item) => item !== null)]];
      }
      if (key === "global" && isRecord(value)) return [[key, visit(value, depth + 1)]];
      if (key === "root" && isRecord(value)) {
        const href = readString(value.href);
        const path = href ? pathOf(href) : null;
        return path === null ? [] : [[key, path]];
      }
      if (key === "href" && typeof value === "string") return [[key, link(value)]];
      return isPlainValue(value) ? [[key, value]] : [];
    });
    return Object.fromEntries(pairs);
  };
  const result = visit(nav, 0);
  return isRecord(result) ? result : {};
}

/** A string, number, boolean or a small record of them, such as `icon: { name, style }`. */
function isPlainValue(value: unknown): boolean {
  if (["string", "number", "boolean"].includes(typeof value)) return true;
  return isRecord(value) && Object.values(value).every((item) => ["string", "number", "boolean"].includes(typeof item));
}
