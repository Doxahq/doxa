import { createElement } from "react";
import {
  resolveSiteConfig,
  toClientSiteConfig,
  type ResolvedLayout,
} from "@doxahq/site-config";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { renderToStaticMarkup } from "react-dom/server";

import { SiteConfigProvider } from "@/src/site-config/site-config-context";
import type { MenuRoute } from "@/src/components/sidebar/menu-items";
import { PageMenu } from "@/src/components/sidebar/pagemenu";

/**
 * For tests: the HTML of the sidebar menu of a site with the given layout,
 * on the given page.
 */
export async function renderPageMenu({
  routes,
  pathname = "/",
  layout = {},
  variant = "docs",
}: {
  routes: MenuRoute[];
  pathname?: string;
  layout?: Partial<ResolvedLayout>;
  variant?: "docs" | "reference";
}): Promise<string> {
  const config = toClientSiteConfig(resolveSiteConfig({ layout }));
  const rootRoute = createRootRoute({
    component: () =>
      createElement(SiteConfigProvider, {
        config,
        children: createElement(PageMenu, { routes, variant }),
      }),
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      createRoute({ getParentRoute: () => rootRoute, path: "$" }),
    ]),
    history: createMemoryHistory({ initialEntries: [pathname] }),
  });
  await router.load();
  return renderToStaticMarkup(createElement(RouterProvider, { router }));
}
