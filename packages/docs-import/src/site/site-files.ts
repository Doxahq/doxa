import type { DocsImportReportItem, DocsImportTool } from "@doxahq/contracts/docs-import";

/**
 * A live docs site, read into the shape of its repository: the converter
 * then works as for a repository, and the exact-copy rules stay the same.
 */
export interface SiteFiles {
  tool: DocsImportTool;
  /** Text files by virtual repository path. An image stands as `siteImageToken(index)`. */
  files: Record<string, string>;
  /** The absolute address of each image that a file uses, by token index. */
  images: string[];
  /** The folder for the downloaded images, for example `.gitbook/assets`. */
  imageFolder: string;
  /**
   * How a page names an image: `relative` to the page file (GitBook), or
   * `root`, from the start of the docs (Mintlify).
   */
  imageLinks: "relative" | "root";
  /** The URL path of each page on the old site, by virtual path. The converter keeps it. */
  pageHrefs: Record<string, string>;
  /** Parts that the reader could not copy. They go to the report, so nothing is left out in silence. */
  skipped: DocsImportReportItem[];
}

const TOKEN_PREFIX = "__DOXA_SITE_IMAGE_";
const TOKEN_PATTERN = /__DOXA_SITE_IMAGE_(\d+)__/g;

/** The place of image `index` in a file, until the image is downloaded. */
export function siteImageToken(index: number): string {
  return `${TOKEN_PREFIX}${index}__`;
}

/** The first file that shows each image, by token index: the page that a report item names. */
export function firstFileOfImages(site: SiteFiles): Map<number, string> {
  const files = new Map<number, string>();
  for (const [path, content] of Object.entries(site.files)) {
    for (const match of content.matchAll(TOKEN_PATTERN)) {
      const index = Number(match[1]);
      if (!files.has(index)) files.set(index, path);
    }
  }
  return files;
}

/**
 * Puts the downloaded images into the files. `storedPath` gives the virtual
 * path of image `index`, or null when it did not download: the file then keeps
 * the old address, and the converter reports the image as missing.
 */
export function finishSiteFiles(site: SiteFiles, storedPath: (index: number) => string | null): Record<string, string> {
  const files: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const [path, content] of Object.entries(site.files)) {
    files[path] = content.replace(TOKEN_PATTERN, (_token, index: string) => {
      const at = Number(index);
      const stored = storedPath(at);
      if (stored === null) return site.images[at] ?? "";
      return site.imageLinks === "root" ? `/${stored}` : relativePath(path, stored);
    });
  }
  return files;
}

/** The path from the folder of `fromFile` to `toFile`: `guides/a.md` → `.gitbook/assets/x.png` = `../.gitbook/assets/x.png`. */
export function relativePath(fromFile: string, toFile: string): string {
  const from = fromFile.split("/").slice(0, -1);
  const to = toFile.split("/");
  let shared = 0;
  while (shared < from.length && shared < to.length - 1 && from[shared] === to[shared]) shared += 1;
  return [...Array<string>(from.length - shared).fill(".."), ...to.slice(shared)].join("/");
}

/** The site limits of one read. A preview reads fewer pages than a project. */
export interface SiteReadLimits {
  maxPages: number;
}

/** A whole-site read. A failure names the error code that the import shows. */
export type SiteReadResult =
  | { ok: true; site: SiteFiles }
  | { ok: false; code: "docs_site_blocked" | "docs_site_unreadable" | "site_too_large" | "docs_not_found"; message: string };
