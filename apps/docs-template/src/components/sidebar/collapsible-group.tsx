import { useEffect, useId, type ReactNode } from "react";
import {
  SIDEBAR_HEADING_BUTTON_CLASS,
  sidebarGroupClass,
  sidebarHeadingClass,
  sidebarHeadingIconClass,
  sidebarListClass,
  type SidebarGroupPlacement,
} from "@doxahq/docs-prose";
import { useLocation } from "@tanstack/react-router";
import { LuChevronDown, LuChevronRight } from "react-icons/lu";

import type { IconName } from "@/src/settings/icons";
import { useCollapsedGroup } from "@/src/lib/sidebar-groups";
import { cn } from "@/src/lib/utils";
import { GroupIcon } from "@/src/components/sidebar/menu-items";
import { useSidebarStyle } from "@/src/components/sidebar/use-sidebar-style";

/**
 * A top-level group heading that collapses and expands its pages. Groups
 * start expanded. The heading has the box of a heading that does not
 * collapse, so the setting does not move the menu. A chevron shows the
 * action: always when collapsed, on hover or focus when expanded.
 */
export function CollapsibleGroup({
  heading,
  icon,
  hrefs,
  placement,
  isReference,
  children,
}: {
  heading: string;
  icon?: IconName;
  /** The pages of the group, at any depth. */
  hrefs: readonly string[];
  placement: SidebarGroupPlacement;
  isReference: boolean;
  children: ReactNode;
}) {
  const style = useSidebarStyle();
  const [collapsed, setCollapsed] = useCollapsedGroup(
    `${heading}\u0000${hrefs[0] ?? ""}`
  );
  const pagesId = useId();
  const pathname = useLocation().pathname;
  const containsCurrent = hrefs.includes(pathname);

  // Opening a page inside a collapsed group shows its link.
  useEffect(() => {
    if (containsCurrent) setCollapsed(false);
  }, [containsCurrent, pathname, setCollapsed]);

  const Chevron = collapsed ? LuChevronRight : LuChevronDown;
  const list = sidebarListClass(style, { dense: isReference });
  return (
    <div className={cn(list, sidebarGroupClass(style, placement))}>
      <button
        type="button"
        aria-expanded={!collapsed}
        aria-controls={pagesId}
        onClick={() => setCollapsed(!collapsed)}
        className={cn(sidebarHeadingClass(style), SIDEBAR_HEADING_BUTTON_CLASS)}
      >
        <span className="flex min-w-0 items-center gap-2">
          <GroupIcon name={icon} className={sidebarHeadingIconClass(style)} />
          <span className="min-w-0 truncate">{heading}</span>
        </span>
        <Chevron
          aria-hidden="true"
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground transition-opacity",
            !collapsed &&
              "opacity-0 group-hover/heading:opacity-100 group-focus-visible/heading:opacity-100"
          )}
        />
      </button>
      <CollapsiblePanel id={pagesId} collapsed={collapsed}>
        <div className={list}>{children}</div>
      </CollapsiblePanel>
    </div>
  );
}

/** The part of the menu that a toggle opens and closes. */
export function CollapsiblePanel({
  id,
  collapsed,
  children,
}: {
  id: string;
  collapsed: boolean;
  children: ReactNode;
}) {
  return (
    <div
      id={id}
      inert={collapsed}
      className={cn(
        "grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none",
        collapsed ? "grid-rows-[0fr]" : "grid-rows-[1fr]"
      )}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  );
}
