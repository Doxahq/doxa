import { useSiteConfig } from "@/src/site-config/site-config-context";
import { docsLayout } from "@doxahq/site-config";

import { Routes } from "@/src/lib/pageroutes";
import { groupMenu } from "@/src/lib/sidebar-groups";
import { CollapsibleGroup } from "@/src/components/sidebar/collapsible-group";
import {
  isMenuHeading,
  isMenuPage,
  MenuHeading,
  MenuSpacer,
  type MenuRoute,
} from "@/src/components/sidebar/menu-items";
import { isNestedMenu, NestedMenu } from "@/src/components/sidebar/nested-menu";
import SubLink from "@/src/components/sidebar/sublink";

interface PageMenuProps {
  isSheet?: boolean;
  routes?: MenuRoute[];
  variant?: "docs" | "reference";
}

export function PageMenu({
  isSheet = false,
  routes,
  variant = "docs",
}: PageMenuProps) {
  const list = routes ?? Routes;
  const isReference = variant === "reference";
  const { collapsibleGroups } = docsLayout(useSiteConfig());

  if (isNestedMenu(list)) {
    return (
      <div
        className={`flex flex-col pb-6 ${isReference ? "gap-0.5" : "gap-1"}`}
      >
        <NestedMenu
          routes={list}
          isReference={isReference}
          isSheet={isSheet}
          collapsibleGroups={collapsibleGroups}
        />
      </div>
    );
  }

  if (collapsibleGroups) {
    return (
      <div
        className={`flex flex-col pb-6 ${isReference ? "gap-0.5" : "gap-1"}`}
      >
        {groupMenu(list, isMenuHeading, isMenuPage).map((block) => {
          if (block.type === "group") {
            return (
              <CollapsibleGroup
                key={`group-${block.heading}-${block.index}`}
                heading={block.heading}
                icon={block.icon}
                hrefs={block.pages.map((page) => page.href)}
                isReference={isReference}
              >
                {block.pages.map((page) => (
                  <SubLink key={page.href} {...page} isSheet={isSheet} />
                ))}
              </CollapsibleGroup>
            );
          }
          const { item, index } = block;
          if ("spacer" in item) {
            return <MenuSpacer key={`spacer-${index}`} index={index} />;
          }
          return isMenuPage(item) ? (
            <SubLink key={item.href} {...item} isSheet={isSheet} />
          ) : null;
        })}
      </div>
    );
  }

  return (
    <div className={`flex flex-col pb-6 ${isReference ? "gap-0.5" : "gap-1"}`}>
      {list.map((item, index) => {
        if ("spacer" in item) {
          return <MenuSpacer key={`spacer-${index}`} index={index} />;
        }
        if (isMenuHeading(item)) {
          return (
            <MenuHeading
              key={`heading-${item.heading}-${index}`}
              heading={item.heading}
              icon={item.icon}
              isReference={isReference}
            />
          );
        }
        if (isMenuPage(item)) {
          return (
            <SubLink
              key={item.href}
              {...{
                ...item,
                href: item.href,
                isSheet,
              }}
            />
          );
        }
        return null;
      })}
    </div>
  );
}
