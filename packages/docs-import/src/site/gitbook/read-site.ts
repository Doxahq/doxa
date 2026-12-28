import { DOCS_IMPORT_LIMITS, type DocsImportReportItem } from "@doxahq/contracts/docs-import";
import { stringify } from "yaml";

import { GITBOOK_SECTIONS_FILE, writeGitbookSections, type GitbookSectionFolder } from "../../sources/gitbook-sections";
import type { SiteFetcher, SiteFetchError } from "../fetcher";
import { siteImageToken, type SiteFiles, type SiteReadLimits, type SiteReadResult } from "../site-files";
import { parseLlmsIndex, type LlmsEntry, type LlmsIndex } from "./llms-index";
import { INDEX_FILE, locateSite, type LocatedSite } from "./locate-site";
import { toRepositoryPage } from "./page-markdown";
import { failOnRefusal, noIndex, ReadFailure, unreadable } from "./read-failure";
import { entriesIn, type ScopeSection, type SiteScope } from "./site-scope";
import { planSpace, ROOT_FILE, spacePages, writeSummary, type SpacePage } from "./summary";
import { readTextBatches } from "./text-batches";

/** Bounds of the index reads: nested `llms.txt` files and their rounds. */
const MAX_NESTED_INDEXES = 200;
const MAX_NESTED_ROUNDS = 4;
/** A section folder is its path below the site. Doxa takes only plain paths. */
const SECTION_FOLDER = /^(?:[A-Za-z0-9_~-][A-Za-z0-9_.~-]{0,199}(?:\/[A-Za-z0-9_~-][A-Za-z0-9_.~-]{0,199}){0,9})?$/;

/**
 * Reads a GitBook site from the live site into the files of its repository:
 * the default version and language of every site section, each in its own
 * folder with `SUMMARY.md` and one `.md` file a page in GitBook syntax, and
 * image tokens for the files that GitBook keeps. All I/O goes through `fetcher`.
 */
export async function readGitbookSite(startUrl: string, fetcher: SiteFetcher, limits: SiteReadLimits): Promise<SiteReadResult> {
  const start = startAddress(startUrl);
  if (!start) return { ok: false, code: "docs_site_unreadable", message: "Doxa could not read this address. Paste the address of a page of the docs." };
  try {
    return await new GitbookSiteReader(start, fetcher, limits).read();
  } catch (error) {
    if (error instanceof ReadFailure) return error.failure;
    throw error;
  }
}

/** One site section on its way into the files. */
interface SectionPart {
  section: ScopeSection;
  /** The folder in the virtual repository: the path of the section below the site. */
  folder: string;
  entries: LlmsEntry[];
}

class GitbookSiteReader {
  private readonly start: URL;
  private readonly fetcher: SiteFetcher;
  private readonly limits: SiteReadLimits;
  private readonly skipped: DocsImportReportItem[] = [];
  private readonly images: string[] = [];
  private readonly imageIndex = new Map<string, number>();
  private imagesFull = false;
  /** The `llms.txt` files that the read asked for. */
  private readonly readIndexes = new Set<string>();

  constructor(start: URL, fetcher: SiteFetcher, limits: SiteReadLimits) {
    this.start = start;
    this.fetcher = fetcher;
    this.limits = limits;
  }

  async read(): Promise<SiteReadResult> {
    const located = await locateSite(this.start, this.fetcher);
    const { scope } = located;
    if (located.index) this.readIndexes.add(located.index.url);
    const siteIndex = located.index ? parseLlmsIndex(located.index.body, located.index.url) : await this.readIndex(scope.site.file(INDEX_FILE));
    const parts = await this.sectionParts(located, siteIndex);
    if (parts.length === 0) throw noIndex(scope.site.url);
    await this.expandGroups(parts, scope);

    const taken = new Set<string>();
    const planned = parts.map((part) => ({ ...part, nodes: planSpace(ownEntries(part), part.section.space, { folder: part.folder, taken }) }));
    const pages = planned.flatMap((part) => [...spacePages(part.nodes)]);
    if (pages.length > this.limits.maxPages) throw this.tooLarge();
    if (pages.length === 0) throw unreadable(`Doxa found no pages in the llms.txt of ${scope.site.url}.`);

    const bodies = await this.fetchPages(pages, scope);
    const files = this.pageFiles(pages, bodies, scope);
    const written = planned.filter((part) => [...spacePages(part.nodes)].some((page) => bodies.has(page.file)));
    for (const part of written) files[part.folder ? `${part.folder}/SUMMARY.md` : "SUMMARY.md"] = writeSummary(part.nodes, (file) => bodies.has(file), part.folder);
    if (siteIndex?.title) files[".gitbook.yaml"] = stringify({ title: siteIndex.title }, { lineWidth: 0 });
    if (written.length > 1) files[GITBOOK_SECTIONS_FILE] = writeGitbookSections(written.map(sectionFolder));

    const site: SiteFiles = {
      tool: "gitbook",
      files,
      images: this.images,
      imageFolder: ".gitbook/assets",
      imageLinks: "relative",
      pageHrefs: Object.fromEntries(pages.filter((page) => bodies.has(page.file)).map((page) => [page.file, page.href])),
      skipped: [...variantItems(scope), ...this.skipped],
    };
    return { ok: true, site };
  }

  private async readIndex(url: string): Promise<LlmsIndex | null> {
    this.readIndexes.add(url);
    const [answer] = await this.fetcher.text([url]);
    if (!answer) return null;
    if (!answer.ok) {
      failOnRefusal(answer, this.start.host);
      return null;
    }
    const index = parseLlmsIndex(answer.body, answer.finalUrl);
    return index.sections.length > 0 ? index : null;
  }

  /**
   * The entries of each section. The index of the site lists most sections;
   * a section that it leaves out has its own `llms.txt`.
   */
  private async sectionParts(located: LocatedSite, siteIndex: LlmsIndex | null): Promise<SectionPart[]> {
    const { scope } = located;
    const listed = siteIndex ? indexSections(siteIndex, located, this.skipped) : [];
    const parts: SectionPart[] = [];
    for (const section of scope.sections) {
      const folder = scope.site.pathOf(new URL(section.space.url));
      if (folder === null || !SECTION_FOLDER.test(folder)) {
        this.skipped.push({ sourcePath: INDEX_FILE, href: null, detail: section.space.url, message: "Doxa cannot keep the address of this section, so it is not in the import." });
        continue;
      }
      parts.push({ section, folder, entries: entriesIn(listed, section.space, scope) });
    }
    const missing = parts.filter((part) => part.entries.length === 0);
    missing.forEach((part) => this.readIndexes.add(part.section.space.file(INDEX_FILE)));
    const answers = await readTextBatches(this.fetcher, missing.map((part) => part.section.space.file(INDEX_FILE)));
    missing.forEach((part, at) => {
      const answer = answers[at]!;
      if (answer.ok) part.entries = entriesIn(parseLlmsIndex(answer.body, answer.finalUrl).sections.flatMap((section) => section.entries), part.section.space, scope);
      else failOnRefusal(answer, this.start.host);
      if (part.entries.length === 0) {
        this.skipped.push({ sourcePath: INDEX_FILE, href: null, detail: part.section.title ?? part.section.space.url, message: "Doxa found no list of the pages of this section, so it is not in the import." });
      }
    });
    return parts.filter((part) => part.entries.length > 0);
  }

  /** A group that `llms.txt` lists without its pages has them in its own `llms.txt`. */
  private async expandGroups(parts: readonly SectionPart[], scope: SiteScope): Promise<void> {
    const read = this.readIndexes;
    for (let round = 0; round < MAX_NESTED_ROUNDS; round += 1) {
      if (parts.reduce((count, part) => count + countPages(part.entries), 0) > this.limits.maxPages) throw this.tooLarge();
      const unread = new Map<string, { entry: LlmsEntry; part: SectionPart }>();
      for (const part of parts) for (const entry of openGroups(part.entries)) if (!read.has(entry.url) && !unread.has(entry.url)) unread.set(entry.url, { entry, part });
      const batch = [...unread.values()].slice(0, Math.max(0, MAX_NESTED_INDEXES - read.size));
      if (batch.length === 0) break;
      const answers = await readTextBatches(this.fetcher, batch.map(({ entry }) => entry.url));
      batch.forEach(({ entry, part }, at) => {
        read.add(entry.url);
        const answer = answers[at]!;
        if (!answer.ok) {
          failOnRefusal(answer, this.start.host);
          this.skipped.push({ sourcePath: INDEX_FILE, href: null, detail: entry.url, message: "The list of the pages of this group did not load, so its pages are not in the import." });
          return;
        }
        const nested = parseLlmsIndex(answer.body, answer.finalUrl);
        entry.children = entriesIn(nested.sections.flatMap((section) => section.entries), part.section.space, scope);
      });
    }
  }

  private async fetchPages(pages: readonly SpacePage[], scope: SiteScope): Promise<Map<string, string>> {
    const bodies = new Map<string, string>();
    const answers = await readTextBatches(this.fetcher, pages.map((page) => page.markdownUrl));
    pages.forEach((page, at) => {
      const answer = answers[at]!;
      if (!answer.ok) {
        failOnRefusal(answer, this.start.host);
        this.skipped.push({ sourcePath: page.file, href: page.href, detail: page.markdownUrl, message: pageFailure(answer) });
        return;
      }
      if (!scope.site.contains(new URL(answer.finalUrl)) || /^\s*<(?:!doctype|html)\b/i.test(answer.body)) {
        this.skipped.push({ sourcePath: page.file, href: page.href, detail: page.markdownUrl, message: "The site did not send the Markdown copy of this page." });
        return;
      }
      bodies.set(page.file, answer.body);
    });
    return bodies;
  }

  /** The page files. A link to a page of any section becomes the relative path of its file. */
  private pageFiles(pages: readonly SpacePage[], bodies: ReadonlyMap<string, string>, scope: SiteScope): Record<string, string> {
    const fileOf = fileLookup(pages.filter((page) => bodies.has(page.file)));
    const files: Record<string, string> = Object.create(null) as Record<string, string>;
    for (const page of pages) {
      const body = bodies.get(page.file);
      if (body === undefined) continue;
      files[page.file] = toRepositoryPage(body, {
        pageUrl: new URL(page.markdownUrl),
        filePath: page.file,
        space: scope.site,
        fileOf,
        imageToken: (url) => this.imageToken(url),
        ...(page.description ? { description: page.description } : {}),
      });
    }
    return files;
  }

  private imageToken(url: string): string | null {
    const known = this.imageIndex.get(url);
    if (known !== undefined) return siteImageToken(known);
    if (this.images.length >= DOCS_IMPORT_LIMITS.maxFiles) {
      if (!this.imagesFull) {
        this.imagesFull = true;
        this.skipped.push({ sourcePath: INDEX_FILE, href: null, detail: url, message: `The site has more than ${DOCS_IMPORT_LIMITS.maxFiles} images. The others keep their GitBook address.` });
      }
      return null;
    }
    this.imageIndex.set(url, this.images.length);
    this.images.push(url);
    return siteImageToken(this.images.length - 1);
  }

  private tooLarge(): ReadFailure {
    return new ReadFailure({ ok: false, code: "site_too_large", message: `The docs have more than ${this.limits.maxPages} pages, more than Doxa reads from one site.` });
  }
}

/**
 * The entries of the site index. When the reader guessed the space, it cannot
 * tell the sections apart, so only the first heading of the index counts.
 */
function indexSections(index: LlmsIndex, located: LocatedSite, skipped: DocsImportReportItem[]): LlmsEntry[] {
  if (!located.guessed || index.sections.length <= 1) return index.sections.flatMap((section) => section.entries);
  for (const section of index.sections.slice(1)) {
    skipped.push({ sourcePath: INDEX_FILE, href: null, detail: section.heading ?? "Pages", message: "This part of the site has its own section on GitBook. Import its address on its own to get it." });
  }
  return index.sections[0]!.entries;
}

/** A section that the site index names by its own `llms.txt` holds the pages of that index directly. */
function ownEntries(part: SectionPart): LlmsEntry[] {
  return part.entries.flatMap((entry) => (entry.isIndex && new URL("./", entry.url).href === part.section.space.url ? entry.children : [entry]));
}

function sectionFolder(part: SectionPart): GitbookSectionFolder {
  return { folder: part.folder, title: part.section.title ?? "Documentation" };
}

function variantItems(scope: SiteScope): DocsImportReportItem[] {
  const items: DocsImportReportItem[] = scope.variants.map((variant) => ({
    sourcePath: INDEX_FILE,
    href: null,
    detail: variant.label ? `${variant.label}: ${variant.url}` : variant.url,
    message: "This is another version or language of the docs. Doxa imports the default one of each section.",
  }));
  if (scope.pastedVariant) {
    items.unshift({
      sourcePath: INDEX_FILE,
      href: null,
      detail: scope.pastedVariant.url,
      message: "The pasted address is in a version or language that is not the default one. Doxa imported the default one of each section.",
    });
  }
  return items;
}

/** The pasted address without its query, hash and `.md` ending. */
function startAddress(value: string): URL | null {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    url.hash = "";
    url.search = "";
    url.pathname = url.pathname.replace(/\.md$/i, "");
    return url;
  } catch {
    return null;
  }
}

/** The file of a live path below the site. The root of a section answers to `readme` too, as on GitBook. */
function fileLookup(pages: readonly SpacePage[]): (livePath: string) => string | undefined {
  const files = new Map<string, string>();
  const add = (path: string, file: string) => {
    if (!files.has(path)) files.set(path, file);
    if (!files.has(path.toLowerCase())) files.set(path.toLowerCase(), file);
  };
  for (const page of pages) {
    const path = page.href.slice(1);
    add(path, page.file);
    if (page.file === ROOT_FILE || page.file.endsWith(`/${ROOT_FILE}`)) add(path ? `${path}/readme` : "readme", page.file);
  }
  return (livePath) => files.get(livePath) ?? files.get(livePath.toLowerCase());
}

function openGroups(entries: readonly LlmsEntry[]): LlmsEntry[] {
  return entries.flatMap((entry) => [...(entry.isIndex && entry.children.length === 0 ? [entry] : []), ...openGroups(entry.children)]);
}

function countPages(entries: readonly LlmsEntry[]): number {
  return entries.reduce((count, entry) => count + (entry.isIndex ? 0 : 1) + countPages(entry.children), 0);
}

function pageFailure(answer: SiteFetchError): string {
  return {
    not_found: "The site answered that this page does not exist, so it is not in the import.",
    too_large: "This page is larger than Doxa reads, so it is not in the import.",
    no_answer: "The site did not answer for this page, so it is not in the import.",
    http_error: `The site answered with an error${answer.status ? ` (${answer.status})` : ""} for this page, so it is not in the import.`,
    blocked: "The site refused this page.",
    robots: "The robots.txt of the site forbids this page.",
  }[answer.reason];
}
