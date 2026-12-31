import { useId, type ReactNode } from "react";
import {
  buildNavTree,
  navNodeDepth,
  type NavTreeItem,
} from "@doxahq/contracts/docs-navigation-tree";
import {
  SIDEBAR_HEADING_BUTTON_CLASS,
  sidebarListClass,
  sidebarPageClass,
} from "@doxahq/docs-prose";
import { useLocation } from "@tanstack/react-router";
import { LuChevronDown, LuChevronRight } from "react-icons/lu";

import type { IconName } from "@/src/settings/icons";
import { useOpenBranch } from "@/src/lib/sidebar-groups";
import { cn } from "@/src/lib/utils";
import {
  CollapsibleGroup,
  CollapsiblePanel,
} from "@/src/components/sidebar/collapsible-group";
import {
  GroupIcon,
  groupPlacement,
  isMenuHeading,
  isMenuPage,
  MenuHeading,
  MenuSpacer,
  type MenuPage,
  type MenuRoute,
} from "@/src/components/sidebar/menu-items";
import SubLink from "@/src/components/sidebar/sublink";
import { useSidebarStyle } from "@/src/components/sidebar/use-sidebar-style";

interface MenuStyle {
  isReference: boolean;
  isSheet: boolean;
  collapsibleGroups: boolean;
}

/** Whether a menu has groups or pages below other ones. */
export function isNestedMenu(routes: readonly MenuRoute[]): boolean {
  return routes.some((route) => navNodeDepth(route) > 0);
}

/**
 * The menu of a navigation with nested groups and parent pages. Top-level
 * groups look as they do in a flat menu. Everything below them opens and
 * closes, and the branch of the current page starts open.
 */
export function NestedMenu({
  routes,
  ...style
}: MenuStyle & { routes: readonly MenuRoute[] }) {
  return <MenuItems items={buildNavTree(routes)} {...style} />;
}

function MenuItems({
  items,
  ...style
}: MenuStyle & { items: readonly NavTreeItem<MenuRoute>[] }) {
  return items.map(({ node, index, children }, position) => {
    if ("spacer" in node) {
      return <MenuSpacer key={`spacer-${index}`} index={index} />;
    }
    if (isMenuHeading(node)) {
      const key = `heading-${node.heading}-${index}`;
      const pages = <MenuItems items={children} {...style} />;
      if (navNodeDepth(node) > 0) {
        return (
          <NestedGroup
            key={key}
            heading={node.heading}
            icon={node.icon}
            hrefs={branchHrefs(children)}
            isReference={style.isReference}
          >
            {pages}
          </NestedGroup>
        );
      }
      const placement = groupPlacement(items[position - 1]?.node);
      return style.collapsibleGroups ? (
        <CollapsibleGroup
          key={key}
          heading={node.heading}
          icon={node.icon}
          hrefs={branchHrefs(children)}
          placement={placement}
          isReference={style.isReference}
        >
          {pages}
        </CollapsibleGroup>
      ) : (
        // The heading and its pages are siblings, as in a flat menu.
        [
          <MenuHeading
            key={key}
            heading={node.heading}
            icon={node.icon}
            placement={placement}
          />,
          <MenuItems key={`pages-${index}`} items={children} {...style} />,
        ]
      );
    }
    if (!isMenuPage(node)) return null;
    return children.length === 0 ? (
      <SubLink key={node.href} {...node} isSheet={style.isSheet} />
    ) : (
      <ParentPage
        key={node.href}
        page={node}
        hrefs={branchHrefs(children)}
        isReference={style.isReference}
        isSheet={style.isSheet}
      >
        <MenuItems items={children} {...style} />
      </ParentPage>
    );
  });
}

/**
 * A group inside another group. Its whole heading is the toggle, drawn as a
 * row of the page links around it.
 */
function NestedGroup({
  heading,
  icon,
  hrefs,
  isReference,
  children,
}: {
  heading: string;
  icon?: IconName;
  hrefs: readonly string[];
  isReference: boolean;
  children: ReactNode;
}) {
  const style = useSidebarStyle();
  const pathname = useLocation().pathname;
  const [open, setOpen] = useOpenBranch(
    `${heading}\u0000${hrefs[0] ?? ""}`,
    pathname,
    hrefs.includes(pathname)
  );
  const pagesId = useId();
  const Chevron = open ? LuChevronDown : LuChevronRight;
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={pagesId}
        onClick={() => setOpen(!open)}
        className={cn(
          sidebarPageClass(style),
          SIDEBAR_HEADING_BUTTON_CLASS,
          "text-left font-medium"
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <GroupIcon name={icon} className="size-4 shrink-0" />
          <span className="min-w-0 truncate">{heading}</span>
        </span>
        <Chevron
          aria-hidden="true"
          className="mr-0.5 size-3.5 shrink-0 text-muted-foreground"
        />
      </button>
      <BranchPanel id={pagesId} open={open} isReference={isReference}>
        {children}
      </BranchPanel>
    </div>
  );
}

/** A page with pages below it: its own link, and a button that opens them. */
function ParentPage({
  page,
  hrefs,
  isReference,
  isSheet,
  children,
}: {
  page: MenuPage;
  hrefs: readonly string[];
  isReference: boolean;
  isSheet: boolean;
  children: ReactNode;
}) {
  const pathname = useLocation().pathname;
  const [open, setOpen] = useOpenBranch(
    page.href,
    pathname,
    page.href === pathname || hrefs.includes(pathname)
  );
  const pagesId = useId();
  const Chevron = open ? LuChevronDown : LuChevronRight;
  return (
    <div>
      <div className="relative">
        <SubLink {...page} isSheet={isSheet} hasToggle />
        <button
          type="button"
          aria-expanded={open}
          aria-controls={pagesId}
          aria-label={`Pages under ${page.title}`}
          onClick={() => setOpen(!open)}
          className="absolute top-1/2 right-1 flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Chevron aria-hidden="true" className="size-3.5" />
        </button>
      </div>
      <BranchPanel id={pagesId} open={open} isReference={isReference}>
        {children}
      </BranchPanel>
    </div>
  );
}

/** The pages of a branch, one step to the right, with a thin guide line. */
function BranchPanel({
  id,
  open,
  isReference,
  children,
}: {
  id: string;
  open: boolean;
  isReference: boolean;
  children: ReactNode;
}) {
  const style = useSidebarStyle();
  return (
    <CollapsiblePanel id={id} collapsed={!open}>
      <div
        className={cn(
          sidebarListClass(style, { dense: isReference }),
          "mt-1 ml-3 border-l border-foreground/10 pl-2"
        )}
      >
        {children}
      </div>
    </CollapsiblePanel>
  );
}

function branchHrefs(items: readonly NavTreeItem<MenuRoute>[]): string[] {
  return items.flatMap(({ node, children }) => [
    ...(isMenuPage(node) ? [node.href] : []),
    ...branchHrefs(children),
  ]);
}
