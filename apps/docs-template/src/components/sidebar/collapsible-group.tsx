import { useEffect, useId, type ReactNode } from "react";
import { useLocation } from "@tanstack/react-router";
import { LuChevronDown, LuChevronRight } from "react-icons/lu";

import { useCollapsedGroup } from "@/src/lib/sidebar-groups";
import { cn } from "@/src/lib/utils";

/**
 * A top-level group heading that collapses and expands its pages. Groups
 * start expanded. The heading is larger than a plain one, and a chevron shows
 * the action: always when collapsed, on hover or focus when expanded.
 */
export function CollapsibleGroup({
  heading,
  hrefs,
  isReference,
  children,
}: {
  heading: string;
  /** The pages of the group, at any depth. */
  hrefs: readonly string[];
  isReference: boolean;
  children: ReactNode;
}) {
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
  return (
    <div className={isReference ? "mt-3" : "mt-2"}>
      <button
        type="button"
        aria-expanded={!collapsed}
        aria-controls={pagesId}
        onClick={() => setCollapsed(!collapsed)}
        className="group/heading flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm font-semibold text-foreground/80 transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="min-w-0 truncate">{heading}</span>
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
        <div
          className={`flex flex-col pt-2 ${isReference ? "gap-0.5" : "gap-1"}`}
        >
          {children}
        </div>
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
