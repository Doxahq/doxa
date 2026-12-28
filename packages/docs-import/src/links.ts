import type { AnchorIndex } from "./anchors";
import type { ImageRegistry } from "./images";
import { dirname, isBelow, isMarkdownPath, joinPath, type Repository } from "./repository";
import type { PagePlan } from "./site-plan";
import type { ConvertedRedirect } from "./types";

export type LinkResult =
  | { url: string; page?: PagePlan }
  /** The link has no target. The text stays without it. */
  | { problem: string };

const PAGE_CANDIDATES = ["", ".md", ".mdx", "/README.md", "/readme.md", "/index.md", "/index.mdx"];

/** Resolves the links of the source to pages of the new site. */
export class LinkResolver {
  private readonly byFile = new Map<string, PagePlan>();
  private readonly byPath = new Map<string, PagePlan>();
  /** The first page in a folder. It answers for a folder without a README. */
  private readonly byFolder = new Map<string, PagePlan>();
  private readonly redirects = new Map<string, string>();
  private readonly repository: Repository;
  private readonly docsPath: string;
  private readonly anchors: AnchorIndex;
  private readonly images: ImageRegistry;

  constructor(options: {
    repository: Repository;
    docsPath: string;
    pages: readonly PagePlan[];
    redirects: readonly ConvertedRedirect[];
    anchors: AnchorIndex;
    images: ImageRegistry;
  }) {
    this.repository = options.repository;
    this.docsPath = options.docsPath;
    this.anchors = options.anchors;
    this.images = options.images;
    for (const page of options.pages) {
      if (!this.byFile.has(page.sourcePath)) this.byFile.set(page.sourcePath, page);
      for (let folder = dirname(page.sourcePath); folder && !this.byFolder.has(folder); folder = dirname(folder)) this.byFolder.set(folder, page);
      for (const path of [page.href, ...page.oldPaths]) {
        if (!this.byPath.has(path.toLowerCase())) this.byPath.set(path.toLowerCase(), page);
      }
    }
    for (const { from, to } of options.redirects) this.redirects.set(from.toLowerCase(), to);
  }

  /** `file` holds the link, and `page` is the page that shows it. They differ in a snippet. */
  resolve(rawUrl: string, file: string, page: PagePlan): LinkResult {
    const url = rawUrl.trim().replace(/^<|>$/g, "");
    if (!url) return { problem: "The link is empty." };
    if (/^(?:broken-reference|\/broken\/)/i.test(url)) return { problem: "The link was already broken in the source." };
    if (/^https?:\/\/app\.gitbook\.com\/(?:o|s|@|spaces|orgs)?\/?/i.test(url)) {
      return { problem: "The link opens the GitBook editor, not a public page." };
    }
    if (url.startsWith("//")) return { url: `https:${url}` };
    if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return { url };
    if (/^www\.[^\s/]+\.[a-z]/i.test(url)) return { url: `https://${url}` };
    if (url.startsWith("#")) return { url: `#${this.translateAnchor(page, url.slice(1))}`, page };

    const [, path = "", query = "", anchor = ""] = /^([^?#]*)(\?[^#]*)?(?:#(.*))?$/.exec(url) ?? [];
    const target = this.findPage(decodePath(path), file, page);
    if (target) {
      const hash = anchor ? `#${this.translateAnchor(target, anchor)}` : "";
      return { url: `${target.href}${query}${hash}`, page: target };
    }
    return this.resolveOther(decodePath(path), file);
  }

  pageAt(href: string): PagePlan | undefined {
    return this.byPath.get(href.replace(/[?#].*$/, "").toLowerCase());
  }

  /** The repository path of a link target, or null when no such file exists. */
  findSourceFile(path: string, file: string): string | null {
    for (const target of this.possibleTargets(path, file)) {
      const found = this.repository.findFile(target);
      if (found) return found;
    }
    return null;
  }

  /** A file that is not in the docs: a script, or the README of a folder of examples. */
  private findOutsideFile(path: string, file: string): string | null {
    for (const target of this.possibleTargets(path, file)) {
      if (this.repository.hasOtherFile(target) && (!this.docsPath || !isBelow(target, this.docsPath))) return target;
      const readme = this.repository.findFile(joinPath(target, "README.md")!);
      if (readme) return readme;
    }
    return null;
  }

  private possibleTargets(path: string, file: string): string[] {
    const folders = path.startsWith("/") ? [this.docsPath, ""] : [dirname(file), this.docsPath];
    return folders.map((folder) => joinPath(folder, path)).filter((target) => target !== null);
  }

  private translateAnchor(page: PagePlan, anchor: string): string {
    return encodeURI(this.anchors.translate(page, decodePath(anchor)));
  }

  private findPage(path: string, file: string, page: PagePlan): PagePlan | undefined {
    const clean = path.replace(/\/+$/, "") || (path.startsWith("/") ? "/" : "");
    const folders = clean.startsWith("/") ? [this.docsPath, ""] : [dirname(file)];
    for (const folder of folders) {
      const joined = joinPath(folder, clean);
      if (joined === null) continue;
      for (const suffix of PAGE_CANDIDATES) {
        const found = this.repository.findFile(joined === "" ? suffix.slice(1) : joined + suffix);
        const target = found === undefined ? undefined : this.byFile.get(found);
        if (target) return target;
      }
    }
    // The link can also be a URL of the old site, and not a file.
    const urls = clean.startsWith("/")
      ? [clean, clean.replace(/^\/[^/]+(?=\/.)/, "")]
      : [joinPath(dirname(page.oldPaths[0] ?? page.href), clean), joinPath(page.oldPaths[0] ?? page.href, clean), clean].flatMap((value) => (value === null ? [] : [`/${value}`]));
    for (const candidate of urls) {
      const key = candidate.replace(/\.(?:html?|mdx?)$/i, "").toLowerCase();
      const redirected = this.redirects.get(key);
      const target = this.byPath.get(key) ?? (redirected ? this.byPath.get(redirected.toLowerCase()) : undefined);
      if (target) return target;
    }
    for (const folder of folders) {
      const joined = joinPath(folder, clean);
      // A README that is not in the menu is no page, so the live docs open it on GitHub.
      if (!joined || joined === this.docsPath || this.repository.findFile(`${joined}/README.md`)) continue;
      const target = this.byFolder.get(joined);
      if (target) return target;
    }
    return undefined;
  }

  private resolveOther(path: string, file: string): LinkResult {
    if (path === "/") return { url: "/" };
    if (/^\/(?:llms(?:-full)?\.txt|sitemap\.xml)$/.test(path)) return { url: path };
    const found = this.findSourceFile(path, file);
    if (found && this.repository.images.has(found)) {
      const image = this.images.use(found);
      return "url" in image ? { url: image.url } : { problem: image.problem };
    }
    // GitBook and Mintlify also send a link to a file outside the docs to the repository.
    const outside = found ?? this.findOutsideFile(path, file);
    if (outside) return { url: `https://github.com/${this.repository.name}/blob/HEAD/${encodeURI(outside)}` };
    if (/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|org|io|dev|net|ai|app)(?:\/|$)/i.test(path)) return { url: `https://${path}` };
    if (/\.[a-z0-9]{1,5}$/i.test(path) && !isMarkdownPath(path)) return { problem: "The import does not copy this file type." };
    return { problem: "The page does not exist in the source." };
  }
}

export function decodePath(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}
