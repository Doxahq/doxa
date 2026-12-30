import type { Repository } from "../repository";
import { isRecord, readString } from "../text";
import type { ConvertedNavNode, ConvertedSection } from "../types";
import { tabSectionSlugs } from "./tab-sections";

/**
 * The file in which a read of a live GitBook site lists its site sections.
 * Each section is a folder with its own `SUMMARY.md`, as one GitBook space.
 * GitBook repositories do not have this file, and the converter reads it only
 * for files from a live site (`pageHrefs`).
 */
export const GITBOOK_SECTIONS_FILE = ".gitbook/doxa-sections.json";

export interface GitbookSectionFolder {
  /** The folder of the section. Empty for the root. */
  folder: string;
  /** The name of the section on the live site, such as "Guides". */
  title: string;
}

const MAX_SECTIONS = 50;
const FOLDER = /^(?:[\w.~-]{1,200}(?:\/[\w.~-]{1,200}){0,9})?$/;

export function writeGitbookSections(sections: readonly GitbookSectionFolder[]): string {
  return `${JSON.stringify({ sections: sections.map(({ folder, title }) => ({ folder, title })) }, null, 2)}\n`;
}

/** The sections of a live site, in the order of the site. Null without the file or with fewer than two sections. */
export function readGitbookSections(repository: Repository): GitbookSectionFolder[] | null {
  const source = repository.pageHrefs.size > 0 ? repository.files.get(GITBOOK_SECTIONS_FILE) : undefined;
  if (source === undefined) return null;
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    return null;
  }
  const list = isRecord(value) && Array.isArray(value.sections) ? value.sections.slice(0, MAX_SECTIONS) : [];
  const sections: GitbookSectionFolder[] = [];
  for (const entry of list) {
    const folder = isRecord(entry) && typeof entry.folder === "string" ? entry.folder : null;
    if (folder === null || !FOLDER.test(folder) || folder.split("/").some((part) => part === "." || part === "..")) continue;
    if (sections.some((known) => known.folder === folder) || !repository.files.has(folder ? `${folder}/SUMMARY.md` : "SUMMARY.md")) continue;
    sections.push({ folder, title: (isRecord(entry) && readString(entry.title)) || "Documentation" });
  }
  return sections.length > 1 ? sections : null;
}

/**
 * The Doxa sections of a GitBook site: the first site section is the default
 * one, and every other one is a section of its own (`tabSectionSlugs`).
 */
export function gitbookSiteSections(parts: readonly { title: string; nodes: ConvertedNavNode[] }[]): ConvertedSection[] {
  const [first, ...rest] = parts;
  const others = rest.filter((part) => part.nodes.length > 0);
  const slugs = tabSectionSlugs(others, first?.nodes);
  const defaults: ConvertedNavNode[] = [...(first?.nodes ?? [])];
  const sections: ConvertedSection[] = [];
  others.forEach((part, index) => {
    const slug = slugs[index];
    if (slug) sections.push({ slug, label: part.title, nodes: part.nodes });
    else defaults.push({ heading: part.title }, ...part.nodes);
  });
  return [{ slug: "default", label: first?.title || "Documentation", nodes: defaults }, ...sections];
}
