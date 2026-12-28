import { normalizeNavDepths, DOCS_NAV_MAX_DEPTH, isNavHeading } from "@doxahq/contracts/docs-navigation-tree";

import type { AllocatedPath } from "../paths";
import type { ImportReport } from "../report";
import type { ConvertedLink, ConvertedNavNode, ConvertedSection } from "../types";

/** Says why a page could not keep its URL. */
export function reportPathChange(report: ImportReport, sourcePath: string, oldPath: string, { href, change }: AllocatedPath): void {
  if (!change) return;
  const reason = {
    reserved: "Doxa uses this address itself, so the page moved.",
    illegal: "A Doxa address cannot hold these characters, so the page moved.",
    duplicate: "Another page has the same address, so this page moved.",
  }[change];
  report.skipped.add({ sourcePath, href, detail: oldPath, message: reason });
}

/** The limits of the Doxa navbar. */
export const MAX_NAVBAR_LINKS = 8;
export const MAX_LINK_LABEL = 40;

/** Adds the sidebar links that open another site to the navbar, because the Doxa sidebar lists only pages. */
export function addSidebarLinks(links: ConvertedLink[], sidebar: readonly { title: string; url: string }[], report: ImportReport, sourcePath: string): ConvertedLink[] {
  const all = [...links];
  for (const { title, url } of sidebar) {
    if (all.some((link) => link.href === url)) continue;
    const isFull = all.length >= MAX_NAVBAR_LINKS;
    report.skipped.add({
      sourcePath,
      href: null,
      detail: `${title}: ${url}`,
      message: isFull
        ? `The Doxa sidebar lists only pages, and the navbar holds ${MAX_NAVBAR_LINKS} links, so this link was left out.`
        : "The Doxa sidebar lists only pages, so this link moved to the navbar.",
    });
    if (!isFull) all.push({ label: title.slice(0, MAX_LINK_LABEL).trim(), href: url, newTab: true });
  }
  return all;
}

/** Drops empty headings, closes gaps in the nesting, and keeps it in the depth that Doxa allows. */
export function finishNavigation(sections: readonly ConvertedSection[]): ConvertedSection[] {
  return sections.map((section) => {
    const limited = section.nodes.map((node) => ("spacer" in node || !node.depth ? node : { ...node, depth: Math.min(node.depth, DOCS_NAV_MAX_DEPTH) }));
    return { ...section, nodes: normalizeNavDepths(withoutEmptyParts(limited)) };
  });
}

function withoutEmptyParts(nodes: readonly ConvertedNavNode[]): ConvertedNavNode[] {
  const kept: ConvertedNavNode[] = [];
  // From the end: a heading stays when a node below it stays.
  let previousLevel = -2;
  for (let index = nodes.length - 1; index >= 0; index -= 1) {
    const node = nodes[index]!;
    if ("spacer" in node) {
      if (kept.length > 0 && !("spacer" in kept.at(-1)!)) kept.push(node);
      previousLevel = -2;
      continue;
    }
    const isHeading = isNavHeading(node);
    const level = isHeading ? (node.depth ?? 0) - 1 : (node.depth ?? 0);
    if (isHeading && previousLevel <= level) continue;
    kept.push(node);
    previousLevel = level;
  }
  while (kept.length > 0 && "spacer" in kept.at(-1)!) kept.pop();
  return kept.reverse();
}
