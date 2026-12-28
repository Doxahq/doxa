import type { RuntimeNavNode, RuntimeNavPage } from "@/src/runtime";

import type { Paths } from "@/src/lib/pageroutes";
import type { SubLinkRoute } from "@/src/components/sidebar/sublink";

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

export function MenuSpacer({ index }: { index: number }) {
  return (
    <div
      className={`${index === 0 ? "" : "mt-4 mb-2 border-t border-foreground/10 dark:border-foreground/[0.06]"}`}
    />
  );
}

export function MenuHeading({
  heading,
  isReference,
}: {
  heading: string;
  isReference: boolean;
}) {
  return (
    <div
      className={`${isReference ? "mt-3 mb-1" : "mt-2 mb-2"} px-2 text-[0.7rem] font-semibold text-foreground/50 dark:text-foreground/45`}
    >
      {heading}
    </div>
  );
}
