import type { RuntimeNavNode, RuntimeNavPage } from "@/src/runtime";
import type { IconName } from "@/src/settings/icons";

import type { Paths } from "@/src/lib/pageroutes";
import type { SubLinkRoute } from "@/src/components/sidebar/sublink";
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

export function MenuSpacer({ index }: { index: number }) {
  return (
    <div
      className={`${index === 0 ? "" : "mt-4 mb-2 border-t border-foreground/10 dark:border-foreground/[0.06]"}`}
    />
  );
}

export function MenuHeading({
  heading,
  icon,
  isReference,
}: {
  heading: string;
  icon?: IconName;
  isReference: boolean;
}) {
  return (
    <div
      className={`${isReference ? "mt-3 mb-1" : "mt-2 mb-2"} flex items-center gap-1.5 px-2 text-[0.7rem] font-semibold text-foreground/50 dark:text-foreground/45`}
    >
      <GroupIcon name={icon} className="size-3.5" />
      <span className="min-w-0">{heading}</span>
    </div>
  );
}

/** The icon of a group heading. A heading without one draws nothing. */
export function GroupIcon({
  name,
  className,
}: {
  name: IconName | undefined;
  className: string;
}) {
  return (
    <DocsIcon
      name={name}
      className={`${className} shrink-0 text-foreground/60`}
    />
  );
}
