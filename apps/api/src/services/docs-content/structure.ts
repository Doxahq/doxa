import {
  DOCS_PAGE_SLUG_PATTERN,
  DOCS_SECTION_SLUG_PATTERN,
  type DocsContentEdit,
} from "@doxahq/contracts";
import {
  DOCS_NAV_MAX_DEPTH,
  cutNavBranch,
  insertNavBranch,
  isNavHeading,
  navAncestors,
  navBranchEnd,
  navGroupEnd,
  navGroups,
  navLevels,
  navNodeDepth,
  navOwnedEnd,
  navParents,
  navPlaceBefore,
  normalizeNavDepths,
  removeNavPage,
  type NavPosition,
} from "@doxahq/contracts/docs-navigation-tree";
import {
  normalizeHref,
  sourcePathForHref,
  type DocsManifest,
} from "@doxahq/docs-engine";

import { DocsContentError } from "./errors";

export interface ContentStructurePage {
  title: string;
  href: string;
  sourcePath: string;
}

export interface ContentStructureSection {
  slug: string;
  label: string;
  default: boolean;
  /** Renderer fields that structure editing does not own. */
  attributes: Record<string, unknown>;
  /**
   * Navigation nodes in one flat list, including fields that the editor does
   * not model. `depth` nests them (see `@doxahq/contracts/docs-navigation-tree`).
   */
  nodes: unknown[];
}

/** The complete editable arrangement of one documentation site. */
export interface ContentStructure {
  pages: ContentStructurePage[];
  sections: ContentStructureSection[];
}

export type StructureBodyWrite =
  | { type: "create"; href: string; content: string }
  | { type: "copy"; fromHref: string; toHref: string; title: string }
  /** Drops the working body of a deleted page, so a later page cannot inherit it. */
  | { type: "remove"; href: string };

export interface StructureEditResult {
  structure: ContentStructure;
  bodyWrites: StructureBodyWrite[];
}

export interface ContentStructureArtifacts {
  manifest: DocsManifest;
  sectionsArtifact: unknown[];
  documentsBySection: Map<string, unknown[]>;
}

interface NodeLocation {
  section: ContentStructureSection;
  /** The position of the node in `section.nodes`. */
  index: number;
  node: Record<string, unknown>;
}

interface HrefChange {
  fromHref: string;
  toHref: string;
  title: string;
}

const DEFAULT_SECTION_SLUG = "default";
const DEFAULT_PAGE_TITLE = "New Page";
const DEFAULT_PAGE_SLUG = "new-page";

/** Converts parsed runtime artifacts into the pure structure-editing model. */
export function contentStructureFromArtifacts(
  manifest: DocsManifest,
  sectionsArtifact: readonly unknown[],
  documentsBySection: ReadonlyMap<string, unknown[]>,
): ContentStructure {
  const sections = sectionsArtifact.map((value) => {
    if (!isRecord(value))
      invalid("The section list contains an invalid entry.");
    const slug = typeof value.slug === "string" ? value.slug.trim() : "";
    const label = typeof value.label === "string" ? value.label.trim() : "";
    if (!slug || !label) invalid("Every section must have a slug and a label.");
    const attributes = Object.fromEntries(
      Object.entries(value).filter(
        ([key]) => key !== "slug" && key !== "label" && key !== "default",
      ),
    );
    return {
      slug,
      label,
      default: value.default === true,
      attributes,
      nodes: editableNodes(documentsBySection.get(slug) ?? []),
    } satisfies ContentStructureSection;
  });
  const structure = {
    pages: manifest.pages.map((page) => ({ ...page })),
    sections,
  } satisfies ContentStructure;
  validateStructure(structure);
  return structure;
}

/** Converts the pure model back into full-replacement working artifacts. */
export function contentStructureToArtifacts(
  structure: ContentStructure,
  baseManifest: DocsManifest,
): ContentStructureArtifacts {
  validateStructure(structure);
  return {
    manifest: {
      ...baseManifest,
      pages: structure.pages.map((page) => ({ ...page })),
    },
    sectionsArtifact: structure.sections.map((section) => ({
      ...section.attributes,
      slug: section.slug,
      label: section.label,
      ...(section.default ? { default: true } : {}),
    })),
    documentsBySection: new Map(
      structure.sections.map((section) => [
        section.slug,
        cloneNodes(section.nodes),
      ]),
    ),
  };
}

/** Applies one validated structure edit without store access or other IO. */
export function applyStructureEdit(
  structure: ContentStructure,
  edit: Exclude<
    DocsContentEdit,
    { type: "set_site_config" | "reset_site_config" | "set_home_page" }
  >,
): StructureEditResult {
  const next = cloneStructure(structure);
  let bodyWrites: StructureBodyWrite[] = [];

  switch (edit.type) {
    case "set_page_content":
    case "reset_page":
      return { structure: next, bodyWrites };
    case "create_section":
      bodyWrites = createSection(next, edit.slug, edit.label);
      break;
    case "rename_section":
      renameSection(next, edit.slug, edit.label);
      break;
    case "create_group":
      bodyWrites = createGroup(
        next,
        edit.sectionSlug,
        edit.heading,
        edit.starterPage === true,
      );
      break;
    case "rename_group":
      renameGroup(next, edit.sectionSlug, edit.groupIndex, edit.heading);
      break;
    case "create_page":
      bodyWrites = createPage(
        next,
        edit.sectionSlug,
        edit.groupIndex,
        edit.title,
        edit.slug,
      );
      break;
    case "rename_page":
      bodyWrites = renamePage(next, edit.href, edit.title, edit.slug);
      break;
    case "set_page_icon":
      setPageIcon(next, edit.href, edit.icon);
      break;
    case "move_section":
      moveSection(next, edit.slug, edit.beforeSlug);
      break;
    case "move_group":
      bodyWrites = moveGroup(
        next,
        edit.sectionSlug,
        edit.groupIndex,
        edit.toSectionSlug,
        edit.beforeGroupIndex,
      );
      break;
    case "move_page":
      bodyWrites = movePage(
        next,
        edit.href,
        edit.toSectionSlug,
        edit.toGroupIndex,
        edit.beforeHref,
      );
      break;
    case "delete_section":
      bodyWrites = deleteSection(next, edit.slug);
      break;
    case "delete_group":
      bodyWrites = deleteGroup(next, edit.sectionSlug, edit.groupIndex);
      break;
    case "delete_page":
      bodyWrites = deletePage(next, edit.href);
      break;
  }

  validateStructure(next);
  return { structure: next, bodyWrites };
}

/**
 * Puts a page of `source` back into `target` where `source` has it: in the
 * same section and group, between the same neighbors, so restoring pages one
 * by one, in any order, rebuilds the source order. A missing section or
 * heading comes back with it. The caller restores the page body.
 */
export function restoreStructurePage(
  target: ContentStructure,
  source: ContentStructure,
  href: string,
): ContentStructure {
  const normalizedHref = normalizeHref(href);
  const next = cloneStructure(target);
  if (next.pages.some((page) => normalizeHref(page.href) === normalizedHref)) {
    return next;
  }

  const page = requireManifestPage(source, normalizedHref);
  const location = requirePageLocation(source, normalizedHref);
  const section = ensureRestoredSection(next, source, location.section);
  insertAtSourcePosition(section, location.section.nodes, location.index);
  next.pages.push({ ...page });
  validateStructure(next);
  return next;
}

/** Sets the title of one page in the manifest and in its navigation entry. */
export function setStructurePageTitle(
  structure: ContentStructure,
  href: string,
  title: string,
): ContentStructure {
  const next = cloneStructure(structure);
  requireManifestPage(next, href).title = title;
  const location = requirePageLocation(next, normalizeHref(href));
  if (typeof location.node.title === "string") location.node.title = title;
  return next;
}

/**
 * The section of `structure` that receives a restored page. A page of the
 * default section keeps an href without a section prefix, so it always goes
 * to the default section of `structure`.
 */
function ensureRestoredSection(
  structure: ContentStructure,
  source: ContentStructure,
  sourceSection: ContentStructureSection,
): ContentStructureSection {
  if (sourceSection.default) {
    const defaultSection = structure.sections.find((section) => section.default);
    if (!defaultSection) invalid("The documentation has no default section.");
    return defaultSection;
  }

  const existing = structure.sections.find(
    (section) => section.slug === sourceSection.slug,
  );
  if (existing) return existing;

  const restored: ContentStructureSection = {
    slug: sourceSection.slug,
    label: sourceSection.label,
    default: false,
    attributes: { ...sourceSection.attributes },
    nodes: [],
  };
  const sourceIndex = source.sections.indexOf(sourceSection);
  const precedingIndex = source.sections
    .slice(0, sourceIndex)
    .map((section) =>
      structure.sections.findIndex((candidate) => candidate.slug === section.slug),
    )
    .filter((index) => index >= 0)
    .at(-1);
  structure.sections.splice(
    precedingIndex === undefined ? structure.sections.length : precedingIndex + 1,
    0,
    restored,
  );
  return restored;
}

/**
 * Inserts a restored page node where the source navigation has it (see
 * `insertBetweenSourceNeighbors`). A group that holds none of its neighbors
 * gets the node at its end, and a missing group comes back with it.
 */
function insertAtSourcePosition(
  section: ContentStructureSection,
  sourceNodes: readonly unknown[],
  sourceIndex: number,
): void {
  if (!insertBetweenSourceNeighbors(section, sourceNodes, sourceIndex)) {
    // A nested group needs the groups around it first.
    const headings = navAncestors(navParents(sourceNodes), sourceIndex)
      .filter((index) => isNavHeading(sourceNodes[index]))
      .reverse();
    for (const index of headings) restoreHeading(section, sourceNodes, index);
    insertAtSourceGroupEnd(section, sourceNodes, sourceIndex);
  }
  nestSourceChildren(section, sourceNodes, sourceIndex);
}

/** Brings back a heading that the section lacks, where the source has it. */
function restoreHeading(
  section: ContentStructureSection,
  sourceNodes: readonly unknown[],
  sourceIndex: number,
): void {
  if (findHeading(section.nodes, headingText(sourceNodes, sourceIndex)) !== null) return;
  if (insertBetweenSourceNeighbors(section, sourceNodes, sourceIndex)) return;
  insertAtSourceGroupEnd(section, sourceNodes, sourceIndex);
}

/**
 * Inserts a copy of a source node right after the nearest node before it in
 * its source group that the section still holds in that group, else right
 * before the nearest such node after it. False when the section has neither.
 */
function insertBetweenSourceNeighbors(
  section: ContentStructureSection,
  sourceNodes: readonly unknown[],
  sourceIndex: number,
): boolean {
  const sourceGroups = navGroups(sourceNodes);
  const sourceLevels = navLevels(sourceNodes);
  const sourceGroup = sourceGroups[sourceIndex] ?? null;
  const sourceLevel = sourceLevels[sourceIndex] ?? 0;
  const node = cloneValue(sourceNodes[sourceIndex]);
  const levels = navLevels(section.nodes);
  const groups = navGroups(section.nodes);

  const findNeighbor = (indexes: readonly number[]): number | null => {
    for (const index of indexes) {
      const isNeighbor =
        sourceGroups[index] === sourceGroup &&
        // Top-level groups and the pages above them do not mix.
        sourceLevels[index]! < 0 === sourceLevel < 0;
      const found = isNeighbor ? findSameNode(section.nodes, sourceNodes[index]) : null;
      if (
        found !== null &&
        headingText(section.nodes, groups[found] ?? null) === headingText(sourceNodes, sourceGroup)
      ) {
        return found;
      }
    }
    return null;
  };

  const before = findNeighbor(range(0, sourceIndex).reverse());
  if (before !== null) {
    // The group can sit at another depth than in the source.
    const shift =
      childLevel(section.nodes, groups[before] ?? null) - childLevel(sourceNodes, sourceGroup);
    insertNodes(section, [node], placeAfter(section.nodes, before, sourceLevel + shift));
    return true;
  }
  const after = findNeighbor(range(sourceIndex + 1, sourceNodes.length));
  if (after === null) return false;
  insertNodes(section, [node], { index: after, level: levels[after] ?? 0 });
  return true;
}

function insertAtSourceGroupEnd(
  section: ContentStructureSection,
  sourceNodes: readonly unknown[],
  sourceIndex: number,
): void {
  const sourceGroup = navGroups(sourceNodes)[sourceIndex] ?? null;
  const isTopLevelGroup = (navLevels(sourceNodes)[sourceIndex] ?? 0) < 0;
  insertNodes(
    section,
    [cloneValue(sourceNodes[sourceIndex])],
    isTopLevelGroup
      ? { index: section.nodes.length, level: -1 }
      : navGroupEnd(
          section.nodes,
          sourceGroup === null
            ? null
            : findHeading(section.nodes, headingText(sourceNodes, sourceGroup)),
        ),
  );
}

/**
 * Puts the child pages of a restored page back below it. They sit right
 * after it at its own level, because deleting the page moved them up.
 */
function nestSourceChildren(
  section: ContentStructureSection,
  sourceNodes: readonly unknown[],
  sourceIndex: number,
): void {
  const parents = navParents(sourceNodes);
  const childHrefs = new Set(
    pageHrefs(sourceNodes.filter((_node, index) => parents[index] === sourceIndex)),
  );
  const parent = findSameNode(section.nodes, sourceNodes[sourceIndex]);
  if (childHrefs.size === 0 || parent === null) return;

  const level = navLevels(section.nodes)[parent]!;
  let index = navBranchEnd(section.nodes, parent);
  while (childHrefs.has(hrefOf(section.nodes[index]) ?? "")) {
    if (navLevels(section.nodes)[index] !== level) return;
    const { rest, branch } = cutNavBranch(section.nodes, index);
    section.nodes = rest;
    insertNodes(section, branch, { index, level: level + 1 });
    index += branch.length;
  }
}

/** The index of the page with the same href, or of the heading with the same text. */
function findSameNode(nodes: readonly unknown[], node: unknown): number | null {
  if (isHeadingNode(node)) return findHeading(nodes, node.heading);
  const href = hrefOf(node);
  const index = href === null ? -1 : nodes.findIndex((candidate) => hrefOf(candidate) === href);
  return index < 0 ? null : index;
}

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from }, (_value, offset) => from + offset);
}

/**
 * The place after a node for a new node at `level`: past everything that
 * would otherwise end up below the new node.
 */
function placeAfter(nodes: readonly unknown[], index: number, level: number): NavPosition {
  const levels = navLevels(nodes);
  const own = levels[index] ?? 0;
  if (level > own) {
    // The first child of a page, or the last one of a group.
    const end = isNavHeading(nodes[index]) ? navBranchEnd(nodes, index) : index + 1;
    return { index: end, level: own + 1 };
  }
  const sibling =
    [index, ...navAncestors(navParents(nodes), index)]
      .filter((candidate) => (levels[candidate] ?? 0) >= level)
      .at(-1) ?? index;
  return { index: navOwnedEnd(nodes, sibling), level };
}

/** The level of the pages directly inside a group. */
function childLevel(nodes: readonly unknown[], group: number | null): number {
  return group === null ? 0 : navNodeDepth(nodes[group]);
}

function headingText(nodes: readonly unknown[], group: number | null): string | null {
  const node = group === null ? null : nodes[group];
  return isHeadingNode(node) ? node.heading : null;
}

function findHeading(nodes: readonly unknown[], text: string | null): number | null {
  const index = nodes.findIndex((node) => isHeadingNode(node) && node.heading === text);
  return index < 0 ? null : index;
}

function createSection(
  structure: ContentStructure,
  slug: string,
  label: string,
): StructureBodyWrite[] {
  validateSectionSlug(slug);
  if (structure.sections.some((section) => section.slug === slug)) {
    invalid(`A section already uses the slug ${slug}.`);
  }
  const conflictingPage = structure.pages.find((page) => {
    const section = findPageSection(structure, page.href);
    return section?.default === true && firstPathSegment(page.href) === slug;
  });
  if (conflictingPage) {
    invalid(`The section slug ${slug} conflicts with an existing page path.`);
  }

  const href = `/${slug}`;
  assertHrefAvailable(structure, href);
  structure.sections.push({
    slug,
    label,
    default: false,
    attributes: {},
    nodes: [{ title: DEFAULT_PAGE_TITLE, href }],
  });
  structure.pages.push(createManifestPage(DEFAULT_PAGE_TITLE, href));
  return [
    { type: "create", href, content: createBlankPageBody(DEFAULT_PAGE_TITLE) },
  ];
}

function renameSection(
  structure: ContentStructure,
  slug: string,
  label: string,
): void {
  const section = requireSection(structure, slug);
  section.label = label;
}

/**
 * Adds a heading at the end of a section. The group starts empty unless the
 * caller asks for a starter page, which the dashboard opens right away.
 */
function createGroup(
  structure: ContentStructure,
  sectionSlug: string,
  heading: string,
  withStarterPage: boolean,
): StructureBodyWrite[] {
  const section = requireSection(structure, sectionSlug);
  section.nodes.push({ heading });
  if (!withStarterPage) return [];

  const href = buildPageHref(section, uniquePageSlug(structure, section));
  section.nodes.push({ title: DEFAULT_PAGE_TITLE, href });
  structure.pages.push(createManifestPage(DEFAULT_PAGE_TITLE, href));
  return [
    { type: "create", href, content: createBlankPageBody(DEFAULT_PAGE_TITLE) },
  ];
}

function renameGroup(
  structure: ContentStructure,
  sectionSlug: string,
  groupIndex: number,
  heading: string,
): void {
  const section = requireSection(structure, sectionSlug);
  const location = requireHeading(section, groupIndex);
  location.node.heading = heading;
}

function createPage(
  structure: ContentStructure,
  sectionSlug: string,
  groupIndex: number | null,
  title: string,
  slug: string,
): StructureBodyWrite[] {
  validatePageSlug(slug);
  const section = requireSection(structure, sectionSlug);
  const href = buildPageHref(section, slug);
  assertHrefAvailable(structure, href);
  const heading = groupIndex === null ? null : requireHeading(section, groupIndex);
  insertNodes(section, [{ title, href }], navGroupEnd(section.nodes, heading?.index ?? null));
  structure.pages.push(createManifestPage(title, href));
  return [{ type: "create", href, content: createBlankPageBody(title) }];
}

function renamePage(
  structure: ContentStructure,
  href: string,
  title: string,
  slug: string,
): StructureBodyWrite[] {
  validatePageSlug(slug);
  const normalizedHref = normalizeHref(href);
  const page = requireManifestPage(structure, normalizedHref);
  const sourceSection = requirePageSection(structure, normalizedHref);
  // A page of an imported tab that is not below the section path keeps the
  // whole path editable, as in the default section.
  const nextHref = isBelowSection(normalizedHref, sourceSection)
    ? buildPageHref(sourceSection, slug)
    : buildPageHref({ ...sourceSection, default: true }, slug);
  assertHrefAvailable(structure, nextHref, new Set([normalizedHref]));

  rewritePage(structure, normalizedHref, nextHref, title);
  page.title = title;
  return [
    {
      type: "copy",
      fromHref: normalizedHref,
      toHref: nextHref,
      title,
    },
  ];
}

/**
 * Sets or removes the icon of every navigation entry for one page. The icon
 * lives in the navigation artifact, where the renderer reads it.
 */
function setPageIcon(
  structure: ContentStructure,
  href: string,
  icon: string | null,
): void {
  const normalizedHref = normalizeHref(href);
  requireManifestPage(structure, normalizedHref);
  let found = false;
  for (const node of structure.sections.flatMap((section) => section.nodes)) {
    if (!isRecord(node) || hrefOf(node) !== normalizedHref) continue;
    found = true;
    if (icon === null) delete node.icon;
    else node.icon = icon;
  }
  if (!found) invalid(`No navigation entry exists for the page at ${normalizedHref}.`);
}

/**
 * Deletes one section with everything inside it.
 *
 * The renderer requires exactly one section marked default, and that section
 * owns the root of the site. Deleting it would leave the documentation with no
 * landing page, so it is refused.
 */
function deleteSection(
  structure: ContentStructure,
  slug: string,
): StructureBodyWrite[] {
  const section = requireSection(structure, slug);
  if (section.default) {
    invalid(
      "The default section holds the start of the documentation and cannot be deleted.",
    );
  }

  const hrefs = pageHrefs(section.nodes);
  structure.sections = structure.sections.filter(
    (candidate) => candidate !== section,
  );
  removePages(structure, hrefs);
  assertDocumentationNotEmpty(structure);
  return hrefs.map(toBodyRemove);
}

/** Deletes one group with every page and nested group it holds. */
function deleteGroup(
  structure: ContentStructure,
  sectionSlug: string,
  groupIndex: number,
): StructureBodyWrite[] {
  const section = requireSection(structure, sectionSlug);
  const heading = requireHeading(section, groupIndex);
  const outerGroup = groupNodeOver(section, heading.index);
  const { rest, branch } = cutNavBranch(section.nodes, heading.index);
  const hrefs = pageHrefs(branch);

  section.nodes = rest;
  removePages(structure, hrefs);
  dropGroupsIfEmpty(section, outerGroup);
  dropSectionIfEmpty(structure, section);
  assertDocumentationNotEmpty(structure);
  return hrefs.map(toBodyRemove);
}

/**
 * Deletes one page, and the group or section it leaves empty. The page's
 * child pages stay, and move up to its level.
 */
function deletePage(
  structure: ContentStructure,
  href: string,
): StructureBodyWrite[] {
  const deletedHref = normalizeHref(href);
  const { section, index } = requirePageLocation(structure, deletedHref);
  const group = groupNodeOver(section, index);

  section.nodes = removeNavPage(section.nodes, index);
  removePages(structure, [deletedHref]);
  dropGroupsIfEmpty(section, group);
  dropSectionIfEmpty(structure, section);
  assertDocumentationNotEmpty(structure);
  return [toBodyRemove(deletedHref)];
}

function removePages(
  structure: ContentStructure,
  hrefs: readonly string[],
): void {
  const removed = new Set(hrefs.map(normalizeHref));
  structure.pages = structure.pages.filter(
    (page) => !removed.has(normalizeHref(page.href)),
  );
}

/**
 * Containers that a delete leaves empty are dropped, so the delete takes them
 * with it. An empty group renders a heading with nothing under it, and an
 * empty section renders a tab that opens on nothing. Only the group and the
 * section that held the deleted node are checked: an empty group elsewhere,
 * such as one `create_group` just added, stays until a page fills it.
 */
function dropGroupsIfEmpty(
  section: ContentStructureSection,
  group: Record<string, unknown> | null,
): void {
  if (!group) return;
  const index = section.nodes.indexOf(group);
  if (index < 0) return;
  const { rest, branch } = cutNavBranch(section.nodes, index);
  if (pageHrefs(branch).length > 0) return;

  // An emptied nested group can leave the group around it empty too.
  const outerGroup = groupNodeOver(section, index);
  section.nodes = rest;
  dropGroupsIfEmpty(section, outerGroup);
}

/** The heading of the nearest group that holds a node, or null without one. */
function groupNodeOver(
  section: ContentStructureSection,
  index: number,
): Record<string, unknown> | null {
  const group = navGroups(section.nodes)[index] ?? null;
  const node = group === null ? null : section.nodes[group];
  return isRecord(node) ? node : null;
}

/** The default section is never dropped, because the documentation always has one. */
function dropSectionIfEmpty(
  structure: ContentStructure,
  section: ContentStructureSection,
): void {
  if (section.default || pageHrefs(section.nodes).length > 0) return;
  structure.sections = structure.sections.filter(
    (candidate) => candidate !== section,
  );
}

/** The documentation must keep at least one page, or the renderer has nothing to serve. */
function assertDocumentationNotEmpty(structure: ContentStructure): void {
  if (structure.pages.length === 0) {
    invalid("The documentation must keep at least one page.");
  }
}

function toBodyRemove(href: string): StructureBodyWrite {
  return { type: "remove", href: normalizeHref(href) };
}

function moveSection(
  structure: ContentStructure,
  slug: string,
  beforeSlug: string | null,
): void {
  const sourceIndex = structure.sections.findIndex(
    (section) => section.slug === slug,
  );
  if (sourceIndex < 0) invalid(`No section exists with the slug ${slug}.`);
  if (beforeSlug === slug) return;
  if (
    beforeSlug !== null &&
    !structure.sections.some((section) => section.slug === beforeSlug)
  ) {
    invalid(`No section exists with the slug ${beforeSlug}.`);
  }

  const [section] = structure.sections.splice(sourceIndex, 1);
  if (!section) invalid(`No section exists with the slug ${slug}.`);
  const insertionIndex =
    beforeSlug === null
      ? structure.sections.length
      : structure.sections.findIndex(
          (candidate) => candidate.slug === beforeSlug,
        );
  structure.sections.splice(insertionIndex, 0, section);
}

/**
 * Moves a group with everything it holds. It becomes a sibling of the group
 * it goes before, at any depth, and a top-level group at the end of a section.
 */
function moveGroup(
  structure: ContentStructure,
  sectionSlug: string,
  groupIndex: number,
  targetSectionSlug: string,
  beforeGroupIndex: number | null,
): StructureBodyWrite[] {
  const sourceSection = requireSection(structure, sectionSlug);
  const targetSection = requireSection(structure, targetSectionSlug);
  const source = requireHeading(sourceSection, groupIndex);
  if (
    sourceSection === targetSection &&
    beforeGroupIndex !== null &&
    beforeGroupIndex === groupIndex
  ) {
    return [];
  }
  const targetHeading =
    beforeGroupIndex === null
      ? null
      : requireHeading(targetSection, beforeGroupIndex);
  const { rest, branch } = cutNavBranch(sourceSection.nodes, source.index);
  if (targetHeading && branch.includes(targetHeading.node)) {
    invalid("The target group moved with the source group.");
  }
  const hrefs = pageHrefs(branch);
  const changes =
    sourceSection === targetSection
      ? []
      : buildHrefChanges(structure, hrefs, sourceSection, targetSection);
  assertHrefChangesAvailable(structure, changes);

  sourceSection.nodes = rest;
  insertNodes(
    targetSection,
    branch,
    targetHeading
      ? navPlaceBefore(
          targetSection.nodes,
          targetSection.nodes.indexOf(targetHeading.node),
        )
      : { index: targetSection.nodes.length, level: -1 },
  );
  for (const change of changes) {
    rewritePage(structure, change.fromHref, change.toHref, change.title);
  }
  return changes.map(toBodyCopy);
}

/**
 * Moves a page with its child pages. Before another page it becomes a sibling
 * of that page. Without one it goes to the end of the target group, directly
 * inside the group.
 */
function movePage(
  structure: ContentStructure,
  href: string,
  targetSectionSlug: string,
  targetGroupIndex: number | null,
  beforeHref: string | null,
): StructureBodyWrite[] {
  const normalizedHref = normalizeHref(href);
  const source = requirePageLocation(structure, normalizedHref);
  const targetSection = requireSection(structure, targetSectionSlug);
  const heading =
    targetGroupIndex === null
      ? null
      : requireHeading(targetSection, targetGroupIndex);
  const before = beforeHref
    ? requirePageInGroup(targetSection, beforeHref, heading)
    : null;
  if (before === source.node) return [];

  const { rest, branch } = cutNavBranch(source.section.nodes, source.index);
  if (
    (before && branch.includes(before)) ||
    (heading && branch.includes(heading.node))
  ) {
    invalid("A page cannot move below itself.");
  }
  const movedHrefs = pageHrefs(branch);
  const changes =
    source.section === targetSection
      ? []
      : buildHrefChanges(structure, movedHrefs, source.section, targetSection);
  assertHrefChangesAvailable(structure, changes);

  source.section.nodes = rest;
  const nodes = targetSection.nodes;
  insertNodes(
    targetSection,
    branch,
    before
      ? navPlaceBefore(nodes, nodes.indexOf(before))
      : navGroupEnd(nodes, heading ? nodes.indexOf(heading.node) : null),
  );
  for (const change of changes) {
    rewritePage(structure, change.fromHref, change.toHref, change.title);
  }
  return changes.map(toBodyCopy);
}

/** The node of a page that must be directly or indirectly in the given group. */
function requirePageInGroup(
  section: ContentStructureSection,
  href: string,
  heading: NodeLocation | null,
): Record<string, unknown> {
  const target = findPageLocationInSection(section, normalizeHref(href));
  if (!target) invalid(`No target page exists at ${normalizeHref(href)}.`);
  if (groupNodeOver(section, target.index) !== (heading?.node ?? null)) {
    invalid("The target page is not inside the selected group.");
  }
  return target.node;
}

function insertNodes(
  section: ContentStructureSection,
  nodes: readonly unknown[],
  position: NavPosition,
): void {
  const next = insertNavBranch(section.nodes, nodes, position);
  if (!next) {
    invalid(`Pages and groups can be nested ${DOCS_NAV_MAX_DEPTH} levels deep at most.`);
  }
  section.nodes = next;
}

function buildHrefChanges(
  structure: ContentStructure,
  hrefs: readonly string[],
  sourceSection: ContentStructureSection,
  targetSection: ContentStructureSection,
): HrefChange[] {
  // A page of an imported tab that is not below the section path keeps its
  // address: the navigation, not the path, puts it in a section.
  return hrefs.flatMap((href) => {
    if (!isBelowSection(href, sourceSection)) return [];
    const page = requireManifestPage(structure, href);
    return [
      {
        fromHref: href,
        toHref: buildPageHref(
          targetSection,
          pageSlugInsideSection(href, sourceSection),
        ),
        title: page.title,
      },
    ];
  });
}

function rewritePage(
  structure: ContentStructure,
  oldHref: string,
  newHref: string,
  title: string,
): void {
  const page = requireManifestPage(structure, oldHref);
  page.href = newHref;
  page.title = title;
  page.sourcePath = sourcePathForHref(newHref);
  for (const section of structure.sections) {
    rewriteNavigationNodes(section.nodes, oldHref, newHref, title);
  }
}

function rewriteNavigationNodes(
  nodes: unknown[],
  oldHref: string,
  newHref: string,
  title: string,
): void {
  for (const node of nodes) {
    if (!isRecord(node) || hrefOf(node) !== oldHref) continue;
    node.href = newHref;
    node.title = title;
  }
}

function assertHrefChangesAvailable(
  structure: ContentStructure,
  changes: readonly HrefChange[],
): void {
  const movedHrefs = new Set(changes.map((change) => change.fromHref));
  const nextHrefs = new Set<string>();
  for (const change of changes) {
    if (nextHrefs.has(change.toHref))
      invalid(`A page already exists at ${change.toHref}.`);
    nextHrefs.add(change.toHref);
    assertHrefAvailable(structure, change.toHref, movedHrefs);
  }
}

function requireSection(
  structure: ContentStructure,
  slug: string,
): ContentStructureSection {
  const section = structure.sections.find(
    (candidate) => candidate.slug === slug,
  );
  if (!section) invalid(`No section exists with the slug ${slug}.`);
  return section;
}

function requireManifestPage(
  structure: ContentStructure,
  href: string,
): ContentStructurePage {
  const normalizedHref = normalizeHref(href);
  const page = structure.pages.find(
    (candidate) => normalizeHref(candidate.href) === normalizedHref,
  );
  if (!page) invalid(`No page exists at ${normalizedHref}.`);
  return page;
}

function requirePageSection(
  structure: ContentStructure,
  href: string,
): ContentStructureSection {
  const section = findPageSection(structure, href);
  if (!section) invalid(`No navigation entry exists for the page at ${href}.`);
  return section;
}

function findPageSection(
  structure: ContentStructure,
  href: string,
): ContentStructureSection | null {
  return (
    structure.sections.find(
      (section) =>
        findPageLocationInSection(section, normalizeHref(href)) !== null,
    ) ?? null
  );
}

function requirePageLocation(
  structure: ContentStructure,
  href: string,
): NodeLocation {
  for (const section of structure.sections) {
    const location = findPageLocationInSection(section, href);
    if (location) return location;
  }
  invalid(`No navigation entry exists for the page at ${href}.`);
}

function findPageLocationInSection(
  section: ContentStructureSection,
  href: string,
): NodeLocation | null {
  const index = section.nodes.findIndex((node) => hrefOf(node) === href);
  const node = section.nodes[index];
  return isRecord(node) ? { section, index, node } : null;
}

function requireHeading(
  section: ContentStructureSection,
  groupIndex: number,
): NodeLocation {
  const node = section.nodes.filter(isHeadingNode)[groupIndex];
  if (!node)
    invalid(
      `No group exists at index ${groupIndex} in section ${section.slug}.`,
    );
  return { section, index: section.nodes.indexOf(node), node };
}

function hrefOf(node: unknown): string | null {
  return isRecord(node) && typeof node.href === "string"
    ? normalizeHref(node.href)
    : null;
}

function pageHrefs(nodes: readonly unknown[]): string[] {
  return nodes.flatMap((node) => hrefOf(node) ?? []);
}

function buildPageHref(section: ContentStructureSection, slug: string): string {
  const cleanSlug = slug.replace(/^\/+|\/+$/g, "");
  if (section.default) return cleanSlug ? `/${cleanSlug}` : "/";
  return cleanSlug ? `/${section.slug}/${cleanSlug}` : `/${section.slug}`;
}

/**
 * True when the href sits below the path of its section. Every href of the
 * default section does. A section of an imported site can also hold pages
 * with other paths.
 */
function isBelowSection(
  href: string,
  section: ContentStructureSection,
): boolean {
  if (section.default) return true;
  const normalizedHref = normalizeHref(href);
  const prefix = `/${section.slug}`;
  return normalizedHref === prefix || normalizedHref.startsWith(`${prefix}/`);
}

function pageSlugInsideSection(
  href: string,
  section: ContentStructureSection,
): string {
  const normalizedHref = normalizeHref(href);
  if (section.default) return normalizedHref.replace(/^\//, "");
  const prefix = `/${section.slug}`;
  if (normalizedHref === prefix) return "";
  if (!normalizedHref.startsWith(`${prefix}/`)) {
    invalid(
      `The page at ${normalizedHref} does not belong to section ${section.slug}.`,
    );
  }
  return normalizedHref.slice(prefix.length + 1);
}

function uniquePageSlug(
  structure: ContentStructure,
  section: ContentStructureSection,
): string {
  let suffix = 1;
  while (true) {
    const slug =
      suffix === 1 ? DEFAULT_PAGE_SLUG : `${DEFAULT_PAGE_SLUG}-${suffix}`;
    const href = buildPageHref(section, slug);
    if (
      !structure.pages.some(
        (page) => normalizeHref(page.href).toLowerCase() === href.toLowerCase(),
      )
    )
      return slug;
    suffix += 1;
  }
}

function createManifestPage(title: string, href: string): ContentStructurePage {
  return { title, href, sourcePath: sourcePathForHref(href) };
}

function createBlankPageBody(title: string): string {
  return `---\ntitle: ${title}\ndescription: \"\"\n---\n\nNew Page!\n`;
}

function validateStructure(structure: ContentStructure): void {
  const slugs = new Set<string>();
  let defaultCount = 0;
  for (const section of structure.sections) {
    validateSectionSlug(section.slug);
    if (!section.label.trim()) invalid("Every section must have a label.");
    if (slugs.has(section.slug))
      invalid(`The section slug ${section.slug} is duplicated.`);
    slugs.add(section.slug);
    if (section.default) defaultCount += 1;
    if (
      section.nodes.some((node) => isRecord(node) && Array.isArray(node.items))
    ) {
      invalid("Pages cannot contain other pages. Use a section group instead.");
    }
  }
  if (defaultCount !== 1)
    invalid("The documentation must have exactly one default section.");

  const hrefs = new Set<string>();
  for (const page of structure.pages) {
    const href = normalizeHref(page.href);
    if (hrefs.has(href)) invalid(`A page already exists at ${href}.`);
    hrefs.add(href);
  }
}

function validateSectionSlug(slug: string): void {
  if (!DOCS_SECTION_SLUG_PATTERN.test(slug))
    invalid(`The section slug ${slug} is invalid.`);
}

function validatePageSlug(slug: string): void {
  if (!DOCS_PAGE_SLUG_PATTERN.test(slug))
    invalid(`The page slug ${slug} is invalid.`);
}

/**
 * Refuses an href that a page already has, also with other letter case: the
 * two pages would be separate files that read as one address.
 */
function assertHrefAvailable(
  structure: ContentStructure,
  href: string,
  leavingHrefs: ReadonlySet<string> = new Set(),
): void {
  const normalizedHref = normalizeHref(href);
  const existing = structure.pages
    .map((page) => normalizeHref(page.href))
    .find(
      (candidate) =>
        candidate.toLowerCase() === normalizedHref.toLowerCase() &&
        !leavingHrefs.has(candidate),
    );
  if (existing === undefined) return;
  invalid(
    existing === normalizedHref
      ? `A page already exists at ${normalizedHref}.`
      : `The page at ${existing} differs from ${normalizedHref} only by letter case.`,
  );
}

function firstPathSegment(href: string): string | null {
  return normalizeHref(href).split("/").filter(Boolean)[0] ?? null;
}

function toBodyCopy(change: HrefChange): StructureBodyWrite {
  return {
    type: "copy",
    fromHref: change.fromHref,
    toHref: change.toHref,
    title: change.title,
  };
}

function cloneStructure(structure: ContentStructure): ContentStructure {
  return {
    pages: structure.pages.map((page) => ({ ...page })),
    sections: structure.sections.map((section) => ({
      ...section,
      attributes: { ...section.attributes },
      nodes: editableNodes(section.nodes),
    })),
  };
}

function cloneNodes(nodes: readonly unknown[]): unknown[] {
  return nodes.map(cloneValue);
}

/** A copy of navigation nodes in the one shape that the editor works with. */
function editableNodes(nodes: readonly unknown[]): unknown[] {
  return normalizeNavDepths(flattenNavigationNodes(nodes));
}

/**
 * Converts legacy recursive navigation into one flat list. A page of a legacy
 * `items` list becomes a sibling of the page that held it, as the renderer
 * shows it. Only `depth` nests nodes.
 */
function flattenNavigationNodes(nodes: readonly unknown[]): unknown[] {
  const flattened: unknown[] = [];

  for (const value of nodes) {
    if (!isRecord(value)) {
      flattened.push(cloneValue(value));
      continue;
    }

    const { items, ...node } = value;
    if (Object.keys(node).length > 0) flattened.push(cloneValue(node));
    if (Array.isArray(items)) flattened.push(...flattenNavigationNodes(items));
  }

  return flattened;
}

function cloneValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cloneValue);
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, cloneValue(entry)]),
  );
}

function isHeadingNode(
  value: unknown,
): value is Record<string, unknown> & { heading: string } {
  return isNavHeading(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalid(message: string): never {
  throw new DocsContentError("invalid", message);
}
