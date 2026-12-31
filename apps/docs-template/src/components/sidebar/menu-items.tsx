import {
  SIDEBAR_DIVIDER_CLASS,
  sidebarGroupClass,
  sidebarHeadingClass,
  sidebarHeadingIconClass,
  type SidebarGroupPlacement,
} from "@doxahq/docs-prose";

import type { RuntimeNavNode, RuntimeNavPage } from "@/src/runtime";
import type { IconName } from "@/src/settings/icons";

import type { Paths } from "@/src/lib/pageroutes";
import { cn } from "@/src/lib/utils";
import type { SubLinkRoute } from "@/src/components/sidebar/sublink";
import { useSidebarStyle } from "@/src/components/sidebar/use-sidebar-style";
import { DocsIcon } from "@/src/components/docs-icon";

export type MenuRoute = Paths | RuntimeNavNode;
export type MenuPage = RuntimeNavPage & SubLinkRoute;

export function isMenuHeading(
  item: MenuRoute
): item is Extract<MenuRoute, { heading: string }> {
  return "heading" in item && !("title" in item);
}

export function isMenuPage(item: MenuRoute): item is MenuPage {
  return "title" in item && "href" in item;
}

/**
 * What is above a top-level group heading, from the menu item before it. A
 * spacer draws its own line, so the group below it needs none.
 */
export function groupPlacement(
  previous: MenuRoute | undefined
): SidebarGroupPlacement {
  if (previous === undefined) return "first";
  return "spacer" in previous ? "after-spacer" : "after-pages";
}

export function MenuSpacer({ index }: { index: number }) {
  return (
    <div className={index === 0 ? "" : cn("mt-4 mb-2", SIDEBAR_DIVIDER_CLASS)} />
  );
}

/** The heading of a group that does not collapse. */
export function MenuHeading({
  heading,
  icon,
  placement,
}: {
  heading: string;
  icon?: IconName;
  placement: SidebarGroupPlacement;
}) {
  const style = useSidebarStyle();
  return (
    <div className={sidebarGroupClass(style, placement)}>
      <div className={sidebarHeadingClass(style)}>
        <GroupIcon name={icon} className={sidebarHeadingIconClass(style)} />
        <span className="min-w-0">{heading}</span>
      </div>
    </div>
  );
}

/**
 * The icon of a group heading, in the color of the heading text. A heading
 * without one draws nothing.
 */
export function GroupIcon({
  name,
  className,
}: {
  name: IconName | undefined;
  className: string;
}) {
  return <DocsIcon name={name} className={className} />;
}
