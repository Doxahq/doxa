import { z } from "zod";

/**
 * Where the docs sidebar sits on a window wider than the page column.
 *
 * - `beside-content`: the sidebar sits next to the text, in a page column
 *   capped at 1440px and centered in the window.
 * - `page-edge`: the page column fills the window. The sidebar sits at its
 *   left edge, the table of contents at its right edge, and the text is
 *   centered between them.
 */
export const SIDEBAR_POSITIONS = ["beside-content", "page-edge"] as const;
export type SidebarPosition = (typeof SIDEBAR_POSITIONS)[number];

/**
 * How the sidebar draws a group heading (the label above a group of pages).
 *
 * - `bold`: the text color and a bold font, at the size of the page links.
 * - `small`: a small label in the muted text color, as the sidebar was
 *   before these styles.
 * - `caps`: a small label in capital letters with wide letter spacing, in
 *   the muted text color.
 */
export const GROUP_HEADING_STYLES = ["bold", "small", "caps"] as const;
export type GroupHeadingStyle = (typeof GROUP_HEADING_STYLES)[number];

/**
 * How the sidebar draws its page links.
 *
 * - `subtle`: the muted text color, quieter than the group headings.
 * - `bright`: the text color, a little dimmer than bold group headings.
 * - `compact`: the muted text color, smaller and closer together.
 */
export const PAGE_LINK_STYLES = ["subtle", "bright", "compact"] as const;
export type PageLinkStyle = (typeof PAGE_LINK_STYLES)[number];

export const layoutSchema = z
  .object({
    sidebar: z.enum(SIDEBAR_POSITIONS).default("beside-content"),
    /**
     * The sidebar's groups (a heading and the pages under it) collapse and
     * expand from their heading. They all start expanded.
     */
    collapsibleGroups: z.boolean().default(false),
    groupHeadings: z.enum(GROUP_HEADING_STYLES).default("bold"),
    pageLinks: z.enum(PAGE_LINK_STYLES).default("subtle"),
    /** A thin line separates each group of the sidebar from the one above it. */
    groupLines: z.boolean().default(true),
  })
  .strict();

export type ResolvedLayout = z.output<typeof layoutSchema>;

/** Every layout value at its default: the same as a config without `layout`. */
export const DEFAULT_LAYOUT: ResolvedLayout = layoutSchema.parse({});

/** The layout values that set the look of the sidebar. */
export type SidebarStyle = Pick<
  ResolvedLayout,
  "groupHeadings" | "pageLinks" | "groupLines"
>;

interface LayoutConfig {
  layout?: Partial<ResolvedLayout>;
}

/** Every layout value of a config. A value the config does not set keeps its default. */
export function resolveLayout(config: LayoutConfig): ResolvedLayout {
  const layout = config.layout ?? {};
  return {
    sidebar: layout.sidebar ?? DEFAULT_LAYOUT.sidebar,
    collapsibleGroups:
      layout.collapsibleGroups ?? DEFAULT_LAYOUT.collapsibleGroups,
    groupHeadings: layout.groupHeadings ?? DEFAULT_LAYOUT.groupHeadings,
    pageLinks: layout.pageLinks ?? DEFAULT_LAYOUT.pageLinks,
    groupLines: layout.groupLines ?? DEFAULT_LAYOUT.groupLines,
  };
}

const LAYOUT_KEYS = layoutSchema.keyof().options;

/** Whether every layout value is at its default, so a config needs no `layout`. */
export function isDefaultLayout(layout: ResolvedLayout): boolean {
  return LAYOUT_KEYS.every((key) => layout[key] === DEFAULT_LAYOUT[key]);
}

/** The sidebar position of a config. A config without `layout` keeps the default. */
export function sidebarPosition(config: LayoutConfig): SidebarPosition {
  return resolveLayout(config).sidebar;
}

/** The look of the sidebar of a config. */
export function sidebarStyle(config: LayoutConfig): SidebarStyle {
  const { groupHeadings, pageLinks, groupLines } = resolveLayout(config);
  return { groupHeadings, pageLinks, groupLines };
}

/**
 * Where the section tabs sit (the links between top-level docs sections).
 *
 * - `below-navbar`: a tab bar under the top bar.
 * - `in-navbar`: the tabs fill the center of the top bar, and the search box
 *   moves to its right side, next to the other buttons.
 *
 * It is not a config field yet. It follows the sidebar position: "Page edge"
 * puts the tabs in the top bar. Themes will be able to choose it later; read
 * it only through `docsLayout`, so they can plug in there.
 */
export const SECTION_TABS_PLACEMENTS = ["below-navbar", "in-navbar"] as const;
export type SectionTabsPlacement = (typeof SECTION_TABS_PLACEMENTS)[number];

export interface DocsLayout extends ResolvedLayout {
  sectionTabs: SectionTabsPlacement;
}

/** The docs page layout of a config: the one place that resolves it. */
export function docsLayout(config: LayoutConfig): DocsLayout {
  const layout = resolveLayout(config);
  return {
    ...layout,
    sectionTabs: layout.sidebar === "page-edge" ? "in-navbar" : "below-navbar",
  };
}
