import {
  navAncestors,
  navParents,
} from "@doxahq/contracts/docs-navigation-tree";

import type { Paths } from "@/src/lib/pageroutes";

interface BreadcrumbInfo {
  trail: string[];
  icon?: string;
}

function isRoute(
  node: Paths
): node is Extract<Paths, { href: string; title: string }> {
  return "href" in node && "title" in node;
}

/** The text of a group or a parent page. */
function nodeLabel(node: Paths): string | null {
  if ("title" in node) return node.title;
  return "heading" in node ? node.heading : null;
}

interface RouteWithIcon {
  title: string;
  href: string;
  icon?: string;
  noLink?: true;
  items?: Paths[];
}

function walk(
  nodes: Paths[],
  parentTrail: string[],
  prefix: string,
  out: Map<string, BreadcrumbInfo>
) {
  const parents = navParents(nodes);
  for (const [index, node] of nodes.entries()) {
    if (!isRoute(node)) continue;

    const trail = [
      ...parentTrail,
      ...navAncestors(parents, index)
        .reverse()
        .flatMap((ancestor) => nodeLabel(nodes[ancestor]) ?? []),
    ];

    const fullHref = `${prefix}${node.href}`;
    const typedNode = node as RouteWithIcon;
    out.set(fullHref, { trail, icon: typedNode.icon });

    if (typedNode.items && typedNode.items.length > 0) {
      walk(typedNode.items, [...trail, node.title], fullHref, out);
    }
  }
}

export function buildBreadcrumbMap(
  nodes: Paths[]
): Map<string, BreadcrumbInfo> {
  const map = new Map<string, BreadcrumbInfo>();
  walk(nodes, [], "", map);
  return map;
}
