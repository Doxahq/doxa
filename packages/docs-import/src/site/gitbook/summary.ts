import { gitbookSlug } from "../../text";
import type { LlmsEntry } from "./llms-index";
import type { SpaceAddress } from "./space-address";

/** One page of the space, with the file that it gets in the virtual repository. */
export interface SpacePage {
  kind: "page";
  title: string;
  /** Virtual repository path: `guides/install.md`, `README.md` for the space root. */
  file: string;
  /** The URL path below the space: `/guides/install`, `/` for the root. */
  href: string;
  /** The address of the `.md` copy. */
  markdownUrl: string;
  description?: string;
  children: SpaceNode[];
}

export type SpaceNode =
  | SpacePage
  /** `## Title` of the table of contents. `slug` is the first part of the address of its pages. */
  | { kind: "group"; title: string; slug: string; children: SpaceNode[] }
  /** An entry that only holds other entries. */
  | { kind: "parent"; title: string; children: SpaceNode[] };

export const ROOT_FILE = "README.md";

export interface SpacePlanOptions {
  /** The folder of the space in the virtual repository: its path below the site. Empty for the root. */
  folder?: string;
  /** Files that other spaces already took, in small letters. */
  taken?: Set<string>;
}

/** Gives each page of the index its virtual file. A file that two entries would share keeps the first. */
export function planSpace(entries: readonly LlmsEntry[], space: SpaceAddress, { folder = "", taken = new Set<string>() }: SpacePlanOptions = {}): SpaceNode[] {
  const files = taken;
  let hasRoot = false;
  const inFolder = (path: string) => (folder ? `${folder}/${path}` : path);
  const toNode = (entry: LlmsEntry, level: number): SpaceNode | null => {
    const url = new URL(entry.url);
    const children = entry.children.flatMap((child) => toNode(child, level + 1) ?? []);
    if (entry.isIndex) {
      const slug = space.pathOf(new URL("./", url));
      if (level === 0 && slug && /^[A-Za-z0-9_.~-]{1,200}$/.test(slug)) return { kind: "group", title: entry.title, slug, children };
      return { kind: "parent", title: entry.title, children };
    }
    const livePath = space.pathOf(url);
    const name = livePath === null ? null : virtualFile(livePath, hasRoot);
    const file = name === null ? null : inFolder(name);
    // The repository finds files in any case, so two names that differ only in case are one file.
    if (livePath === null || name === null || file === null || files.has(file.toLowerCase())) return children.length > 0 ? { kind: "parent", title: entry.title, children } : null;
    files.add(file.toLowerCase());
    if (name === ROOT_FILE) hasRoot = true;
    return {
      kind: "page",
      title: entry.title,
      file,
      href: name === ROOT_FILE ? `/${folder}` : `/${inFolder(livePath)}`,
      markdownUrl: entry.url,
      ...(entry.description ? { description: entry.description } : {}),
      children,
    };
  };
  return entries.flatMap((entry) => toNode(entry, 0) ?? []);
}

/** `guides/install` → `guides/install.md`. The space root is `README.md`. Null for a path that is no safe file name. */
function virtualFile(livePath: string, hasRoot: boolean): string | null {
  if (!hasRoot && (livePath === "" || /^readme$/i.test(livePath))) return ROOT_FILE;
  const path = virtualPath(livePath);
  const file = path === null ? null : `${path}.md`;
  return file === null || file.toLowerCase() === ROOT_FILE.toLowerCase() ? null : file;
}

/** The decoded live path as a safe folder path, or null. */
export function virtualPath(livePath: string): string | null {
  if (livePath === "") return null;
  const segments: string[] = [];
  for (const segment of livePath.split("/")) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      return null;
    }
    if (!decoded || decoded === "." || decoded === ".." || /[\u0000-\u001f/\\]/.test(decoded) || decoded.length > 200) return null;
    segments.push(decoded);
  }
  return segments.join("/");
}

export function* spacePages(nodes: readonly SpaceNode[]): Generator<SpacePage> {
  for (const node of nodes) {
    if (node.kind === "page") yield node;
    yield* spacePages(node.children);
  }
}

/**
 * Writes `SUMMARY.md` in GitBook syntax. A page that `hasFile` does not know
 * stays in the list without a link, so the pages below it keep their place.
 */
export function writeSummary(nodes: readonly SpaceNode[], hasFile: (file: string) => boolean, folder = ""): string {
  const lines = ["# Table of contents", ""];
  let inGroup = false;
  const writeItem = (node: SpaceNode, level: number) => {
    const indent = "  ".repeat(level);
    const title = oneLine(node.title);
    if (node.kind === "page" && hasFile(node.file)) lines.push(`${indent}* [${title}](${summaryTarget(folder ? node.file.slice(folder.length + 1) : node.file)})`);
    else lines.push(`${indent}* ${title || "Untitled"}`);
    node.children.forEach((child) => writeItem(child, level + 1));
  };
  for (const node of nodes) {
    if (node.kind === "group") {
      const title = oneLine(node.title) || "Pages";
      // GitBook takes the address of a group from its id when the title gives another slug.
      const anchor = gitbookSlug(title) === node.slug ? "" : `<a href="#${node.slug}" id="${node.slug}"></a>`;
      lines.push("", `## ${anchor}${title}`, "");
      node.children.forEach((child) => writeItem(child, 0));
      inGroup = true;
      continue;
    }
    if (inGroup) {
      // A page after a group belongs to no group.
      lines.push("", "***", "");
      inGroup = false;
    }
    writeItem(node, 0);
  }
  return `${lines.join("\n").replace(/\n{3,}/g, "\n\n")}\n`;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function summaryTarget(file: string): string {
  return encodeURI(file).replace(/[()]/g, (char) => (char === "(" ? "%28" : "%29"));
}
