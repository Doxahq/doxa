import { createElement } from "react";
import { SiteConfigProvider } from "@/src/site-config/site-config-context";
import { resolveSiteConfig, toClientSiteConfig } from "@doxahq/site-config";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";

import { isOpenBranch } from "@/src/lib/sidebar-groups";
import type { MenuRoute } from "@/src/components/sidebar/menu-items";
import { PageMenu } from "@/src/components/sidebar/pagemenu";

const nested: MenuRoute[] = [
  { title: "Welcome", href: "/" },
  { heading: "Guides" },
  { title: "Setup", href: "/setup" },
  { title: "Mac", href: "/setup/mac", depth: 1 },
  { heading: "Cloud", depth: 1 },
  { title: "AWS", href: "/aws", depth: 1 },
  { title: "Regions", href: "/aws/regions", depth: 2 },
  { title: "FAQ", href: "/faq" },
];
const flat = nested.map(({ ...node }) => {
  if ("depth" in node) delete node.depth;
  return node;
});

describe("nested sidebar menu", () => {
  test("renders the branch of the current page open, and the others closed", async () => {
    const html = await render(nested, "/aws/regions");
    expect(toggles(html)).toEqual([
      ["Pages under Setup", false],
      ["Cloud", true],
      ["Pages under AWS", true],
    ]);
    // Closed pages stay in the HTML, out of reach of the keyboard.
    expect(html).toMatch(/inert=""[^>]*>.*?\/setup\/mac/);
  });

  test("opens a parent page on its own page, and keeps its link", async () => {
    const html = await render(nested, "/setup");
    expect(toggles(html)[0]).toEqual(["Pages under Setup", true]);
    expect(html).toMatch(/<a [^>]*href="\/setup"/);
    // The button is next to the link, not inside it.
    expect(html).not.toMatch(/<a (?:(?!<\/a>).)*<button/);
  });

  test("points every toggle at the pages that it opens", async () => {
    const html = await render(nested, "/");
    const targets = [...html.matchAll(/aria-controls="([^"]+)"/g)].map(
      ([, id]) => id
    );
    expect(new Set(targets).size).toBe(3);
    for (const id of targets) expect(html).toContain(`id="${id}"`);
  });

  test("shows the pages in reading order", async () => {
    const hrefs = [
      ...(await render(nested, "/")).matchAll(/<a [^>]*href="([^"]+)"/g),
    ].map(([, href]) => href);
    expect(hrefs).toEqual([
      "/",
      "/setup",
      "/setup/mac",
      "/aws",
      "/aws/regions",
      "/faq",
    ]);
  });

  test("keeps collapsible top-level groups above the nested ones", async () => {
    expect(toggles(await render(nested, "/", true))).toEqual([
      ["Guides", true],
      ["Pages under Setup", false],
      ["Cloud", false],
      ["Pages under AWS", false],
    ]);
  });

  test.each([
    ["a flat menu", false, false],
    ["a flat menu with collapsible groups", false, true],
    ["a nested menu", true, false],
    ["a nested menu with collapsible groups", true, true],
  ])(
    "draws the icon of a group heading in %s",
    async (_name, isNested, collapsibleGroups) => {
      const routes: MenuRoute[] = [
        { heading: "Guides", icon: "bookOpen" },
        { title: "Setup", href: "/setup" },
        { heading: "Cloud", icon: "bookOpen", ...(isNested ? { depth: 1 } : {}) },
        { title: "AWS", href: "/aws", ...(isNested ? { depth: 1 } : {}) },
        { heading: "Plain" },
        { title: "FAQ", href: "/faq" },
      ];
      const html = await render(routes, "/", collapsibleGroups);
      expect(groupIconCount(html)).toBe(2);
    }
  );

  test("a flat menu gets no toggle and no guide line", async () => {
    const html = await render(flat, "/setup");
    expect(toggles(html)).toEqual([]);
    expect(html).not.toContain("border-l");
  });
});

describe("isOpenBranch", () => {
  test.each([
    ["starts closed", undefined, false, false],
    ["starts open around the current page", undefined, true, true],
    [
      "keeps the choice of the reader on the page",
      { open: false, pathname: "/now" },
      true,
      false,
    ],
    [
      "opens for another page inside it",
      { open: false, pathname: "/before" },
      true,
      true,
    ],
    [
      "stays open after the reader leaves it",
      { open: true, pathname: "/before" },
      false,
      true,
    ],
  ])("%s", (_name, choice, containsCurrent, open) => {
    expect(isOpenBranch(choice, "/now", containsCurrent)).toBe(open);
  });
});

async function render(
  routes: MenuRoute[],
  pathname: string,
  collapsibleGroups = false
): Promise<string> {
  const config = toClientSiteConfig(
    resolveSiteConfig({ layout: { collapsibleGroups } })
  );
  const rootRoute = createRootRoute({
    component: () =>
      createElement(SiteConfigProvider, {
        config,
        children: createElement(PageMenu, { routes }),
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

/** The icons drawn beside group headings. */
function groupIconCount(html: string): number {
  return [...html.matchAll(/<svg [^>]*class="[^"]*text-foreground\/60/g)]
    .length;
}

/** The name and the state of every toggle. */
function toggles(html: string): [string, boolean][] {
  return [...html.matchAll(/<button ([^>]*)>(.*?)<\/button>/g)].map(
    ([, attributes, content]) => [
      /aria-label="([^"]*)"/.exec(attributes)?.[1] ??
        content.replace(/<[^>]*>/g, ""),
      attributes.includes('aria-expanded="true"'),
    ]
  );
}
