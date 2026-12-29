import type { AdoptedSite } from "@doxahq/contracts";
import type { PageEdit } from "../state/planning";
import type { DocumentationStructure } from "../types";
import { mapPages, routeOf, withUniqueRoutes } from "./published-routes";

/**
 * The structure rules of an adopted (imported) site.
 *
 * The old site's URLs are a promise of the import, so every page of the
 * imported structure keeps its route. A page is the same page when its ID
 * matches, also when the plan moved it to another section. With the `fix`
 * scope the plan adds no page: only what the code proves wrong may change.
 *
 * `imported` is the structure that the run edits: the seed of the first run,
 * or the published structure of a later one.
 */
export function applyAdoptedStructure(
  structure: DocumentationStructure,
  imported: DocumentationStructure,
  changeScope: AdoptedSite["changeScope"],
): DocumentationStructure {
  const routes = importedRoutes(imported);
  const kept = mapPages(structure, (_section, page) => {
    const route = routes.get(page.id);
    return route ? { ...page, canonicalRoute: route } : page;
  });
  const scoped = changeScope === "fix" ? withoutNewPages(kept, importedPageIds(imported)) : kept;
  return withUniqueRoutes(scoped);
}

/** The route of each imported page by ID. An ID that two sections share is left out: it names no single page. */
function importedRoutes(imported: DocumentationStructure): Map<string, string> {
  const routes = new Map<string, string>();
  const shared = new Set<string>();
  for (const section of imported.sections) {
    for (const page of section.pages) {
      if (routes.has(page.id)) shared.add(page.id);
      routes.set(page.id, routeOf(section, page));
    }
  }
  for (const id of shared) routes.delete(id);
  return routes;
}

function importedPageIds(imported: DocumentationStructure): Set<string> {
  return new Set(imported.sections.flatMap((section) => section.pages.map((page) => page.id)));
}

/** Drops the pages that the plan added. A section that only held new pages goes with them. */
function withoutNewPages(structure: DocumentationStructure, importedIds: ReadonlySet<string>): DocumentationStructure {
  const sections = structure.sections
    .map((section) => ({ ...section, pages: section.pages.filter((page) => importedIds.has(page.id)) }))
    .filter((section) => section.pages.length > 0);
  return { ...structure, sections };
}

/**
 * The page edits of a run on an adopted site: every page that the run writes
 * again and that the baseline has is edited from its published text, never
 * written fresh, also when the run rewrites every page (a new writer
 * contract, or code changes that no page depends on). A page keeps the
 * changed files of its source edit. Project instructions do not reopen a
 * page: on an adopted site a page changes only when its code changes.
 */
export function adoptedPageEdits(input: {
  regeneratePageIds: readonly string[];
  previousPages: readonly { pageId: string; artifactKey: string }[];
  sourceEdits: Readonly<Record<string, PageEdit>>;
  /** Pages that a template renders, which no writer edits. */
  templatePageIds: ReadonlySet<string>;
}): Record<string, PageEdit> {
  const previousById = new Map(input.previousPages.map((page) => [page.pageId, page]));
  const edits: Record<string, PageEdit> = {};
  for (const pageId of input.regeneratePageIds) {
    const previous = previousById.get(pageId);
    if (!previous || input.templatePageIds.has(pageId)) continue;
    edits[pageId] = { artifactKey: previous.artifactKey, changedSources: input.sourceEdits[pageId]?.changedSources ?? [] };
  }
  return edits;
}
