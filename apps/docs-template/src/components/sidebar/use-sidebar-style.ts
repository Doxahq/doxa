import { sidebarStyle, type SidebarStyle } from "@doxahq/site-config";

import { useSiteConfig } from "@/src/site-config/site-config-context";

/** The look of the sidebar that the site config chooses. */
export function useSidebarStyle(): SidebarStyle {
  return sidebarStyle(useSiteConfig());
}
