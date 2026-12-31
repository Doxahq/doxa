import { useSiteConfig } from "@/src/site-config/site-config-context";
import {
  SIDEBAR_PAGE_ACTIVE_CLASS,
  SIDEBAR_PAGE_ACTIVE_HOVER_CLASS,
  SIDEBAR_PAGE_HOVER_CLASS,
  sidebarPageClass,
} from "@doxahq/docs-prose";
import { useLocation } from "@tanstack/react-router";

import type { IconName } from "@/src/settings/icons";
import { createDocsSidebarLinkPreload } from "@/src/lib/preload-policy";
import { cn } from "@/src/lib/utils";
import { SheetClose } from "@/src/components/ui/sheet";
import Anchor from "@/src/components/anchor";
import {
  isHttpMethodBadge,
  SidebarNavMarker,
  sidebarNavTitle,
} from "@/src/components/sidebar/http-method-badge";
import { useSidebarStyle } from "@/src/components/sidebar/use-sidebar-style";

export interface SubLinkRoute {
  title: string;
  href: string;
  icon?: IconName;
  badge?: string;
  noLink?: true;
}

export default function SubLink(
  props: SubLinkRoute & {
    isSheet: boolean;
    /** Leaves room for the button that opens the pages below this one. */
    hasToggle?: boolean;
  }
) {
  const docsSidebarLinkPreload = createDocsSidebarLinkPreload(
    useSiteConfig().features
  );
  const style = useSidebarStyle();
  const location = useLocation();
  const path = location.pathname;

  const { title, href, icon, badge, noLink, isSheet, hasToggle } = props;
  const isActive = path === href;
  const displayTitle = sidebarNavTitle(title, badge);

  const Comp = (
    <Anchor
      activeClassName="text-primary font-medium"
      href={href}
      title={displayTitle}
      {...docsSidebarLinkPreload}
      className={cn(
        sidebarPageClass(style),
        SIDEBAR_PAGE_HOVER_CLASS,
        isActive && [SIDEBAR_PAGE_ACTIVE_CLASS, SIDEBAR_PAGE_ACTIVE_HOVER_CLASS],
        hasToggle && "pr-8"
      )}
    >
      <SidebarNavMarker icon={icon} badge={badge} />
      <span className="min-w-0 truncate">{displayTitle}</span>
      {badge && !isHttpMethodBadge(badge) && (
        <span className="ml-auto shrink-0 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[0.65rem] leading-none text-muted-foreground">
          {badge}
        </span>
      )}
    </Anchor>
  );

  const titleOrLink = !noLink ? (
    isSheet ? (
      <SheetClose asChild>{Comp}</SheetClose>
    ) : (
      Comp
    )
  ) : (
    <h2 className="flex items-center gap-2 px-2 py-1.5 text-sm font-semibold text-foreground">
      <SidebarNavMarker icon={icon} badge={badge} />
      <span>{displayTitle}</span>
    </h2>
  );

  return <div className="flex flex-col">{titleOrLink}</div>;
}
