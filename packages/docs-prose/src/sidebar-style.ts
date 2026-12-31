import type { GroupHeadingStyle, PageLinkStyle, SidebarStyle } from "@doxahq/site-config";

import { cn } from "./lib/cn";

/**
 * The class names of the docs sidebar, for each sidebar style of the site
 * config. The docs renderer draws its sidebar with them, and the dashboard
 * draws its sidebar preview with them, so the preview looks like the site.
 *
 * A group heading has one box whether the groups collapse or not: the button
 * of a collapsible group adds only interaction classes. Turning collapsible
 * groups on or off therefore does not move the menu.
 */

/** What is above a group heading in the menu. */
export type SidebarGroupPlacement = "first" | "after-spacer" | "after-pages";

/** The thin line of the sidebar: between two groups, and for a spacer. */
export const SIDEBAR_DIVIDER_CLASS =
  "border-t border-foreground/10 dark:border-foreground/[0.06]";

const HEADING_TEXT: Record<GroupHeadingStyle, string> = {
  bold: "py-1.5 text-sm font-semibold text-foreground",
  small: "py-1 text-[0.7rem] leading-4 font-semibold text-muted-foreground",
  caps: "py-1 text-[0.7rem] leading-4 font-semibold tracking-[0.08em] text-muted-foreground uppercase",
};

const HEADING_ICON_SIZE: Record<GroupHeadingStyle, string> = {
  bold: "size-4",
  small: "size-3.5",
  caps: "size-3.5",
};

const PAGE_TEXT: Record<PageLinkStyle, string> = {
  subtle: "py-1.5 text-sm text-muted-foreground",
  bright: "py-1.5 text-sm text-foreground/80",
  compact: "py-1 text-[0.8125rem] leading-5 text-muted-foreground",
};

/** The space between two items of a list: a dense list (the API reference) is tighter. */
const LIST_GAP: Record<PageLinkStyle, { normal: string; dense: string }> = {
  subtle: { normal: "gap-1", dense: "gap-0.5" },
  bright: { normal: "gap-1", dense: "gap-0.5" },
  compact: { normal: "gap-0.5", dense: "gap-px" },
};

/**
 * The space above a group. A group below other pages gets the line between
 * groups when the site has lines, or a wider gap when it does not. The first
 * group and a group below a spacer get nothing: the spacer draws its own line.
 */
export function sidebarGroupClass(
  style: SidebarStyle,
  placement: SidebarGroupPlacement
): string {
  if (placement !== "after-pages") return "";
  return style.groupLines ? cn("mt-2.5 pt-3.5", SIDEBAR_DIVIDER_CLASS) : "mt-4";
}

/** The box and the text of a group heading. */
export function sidebarHeadingClass(style: SidebarStyle): string {
  return cn(
    "flex w-full min-w-0 items-center gap-2 rounded-md px-2 text-left",
    HEADING_TEXT[style.groupHeadings]
  );
}

/**
 * What a group heading adds when it is the button of a collapsible group.
 * Only interaction classes: the box stays the one of `sidebarHeadingClass`.
 */
export const SIDEBAR_HEADING_BUTTON_CLASS =
  "group/heading cursor-pointer justify-between outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";

/** The icon of a group heading. It takes the color of the heading text. */
export function sidebarHeadingIconClass(style: SidebarStyle): string {
  return cn(HEADING_ICON_SIZE[style.groupHeadings], "shrink-0");
}

/** The box and the text of a page link, and of a row that opens nested pages. */
export function sidebarPageClass(style: SidebarStyle): string {
  return cn(
    "flex w-full min-w-0 items-center gap-2 rounded-md px-2",
    PAGE_TEXT[style.pageLinks]
  );
}

/** A page link under the pointer. */
export const SIDEBAR_PAGE_HOVER_CLASS = "hover:bg-muted hover:text-foreground";

/** The link of the page that is open. */
export const SIDEBAR_PAGE_ACTIVE_CLASS = "bg-primary/10 font-medium text-primary";

/** The link of the page that is open, under the pointer. */
export const SIDEBAR_PAGE_ACTIVE_HOVER_CLASS =
  "hover:bg-primary/15 hover:text-primary";

/** A column of sidebar items: the whole menu, a group, or the pages of a group. */
export function sidebarListClass(
  style: SidebarStyle,
  { dense = false }: { dense?: boolean } = {}
): string {
  const gap = LIST_GAP[style.pageLinks];
  return cn("flex flex-col", dense ? gap.dense : gap.normal);
}
