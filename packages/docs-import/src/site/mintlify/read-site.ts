import type { DocsImportReportItem } from "@doxahq/contracts/docs-import";

import type { SiteFetcher, SiteFetchFailure, SiteTextResult } from "../fetcher";
import { configuredSpecSources } from "../../sources/mintlify-navigation";
import type { SiteFiles, SiteReadLimits, SiteReadResult } from "../site-files";
import { repositoryLink, siteLocation, webUrl, type SiteLocation } from "./addresses";
import { readSpecFiles } from "./api-specs";
import { buildDocsJson } from "./docs-json";
import { readMintlifyPage, type MintlifyPageData, type MintlifyPageResult } from "./manifest";
import { discoverMenu } from "./menu-discovery";
import { navigationPages, pickLanguage } from "./navigation";
import { PageCache } from "./page-cache";
import { pageContent, virtualPath } from "./page-content";
import { SiteImages } from "./site-images";
import { readSitemap, sitemapAddress } from "./sitemap";

const CONFIG_PATH = "docs.json";
const IMAGE_FOLDER = "images/doxa-site";

const FETCH_MESSAGES: Readonly<Record<Exclude<SiteFetchFailure, "blocked">, string>> = {
  not_found: "The site answered that this page does not exist, so it was not copied.",
  robots: "The robots.txt of the site does not let Doxa read this page, so it was not copied.",
  too_large: "This page is larger than Doxa reads, so it was not copied.",
  no_answer: "The site did not send this page in time, or sent Doxa to another site, so it was not copied.",
  http_error: "The site answered with an error for this page, so it was not copied.",
};

/**
 * Reads a published Mintlify site into the files of its repository:
 * `docs.json` with the whole menu, one `.mdx` file for each page of the menu
 * and of the sitemap, and the image addresses. All I/O goes through `fetcher`.
 */
export async function readMintlifySite(startUrl: string, fetcher: SiteFetcher, limits: SiteReadLimits): Promise<SiteReadResult> {
  const start = webUrl(startUrl);
  if (!start) return { ok: false, code: "docs_not_found", message: "This is not a web address." };
  const [first] = await fetcher.text([start.href]);
  if (!first) return { ok: false, code: "docs_site_unreadable", message: `${start.host} sent no answer.` };
  if (!first.ok) return startFailure(first, start.host);
  const home = readMintlifyPage(first.body);
  if (!home.ok) {
    return home.reason === "not_mintlify"
      ? { ok: false, code: "docs_not_found", message: `Doxa found no Mintlify docs at ${start.host}.` }
      : { ok: false, code: "docs_site_unreadable", message: `Doxa could not read the Mintlify data of ${start.host}.` };
  }
  const finalUrl = webUrl(first.finalUrl) ?? start;
  const location = siteLocation(finalUrl, home.page);

  const skipped: DocsImportReportItem[] = [];
  const picked = pickLanguage(home.page.nav);
  for (const language of picked.otherLanguages) {
    skipped.push({ sourcePath: CONFIG_PATH, href: null, detail: `Language ${language}`, message: "Doxa copies one language from a live site. Only the default one was copied." });
  }
  const pages = new PageCache(fetcher, location);
  pages.set(home.page.href, first, home);
  const discovered = await discoverMenu(picked.nav, pages, limits.maxPages);
  if (!discovered.ok) return discovered.reason === "blocked" ? blockedFailure(location) : tooLarge(discovered.pageCount, limits);
  const { nav } = discovered;
  const menu = navigationPages(nav);
  if (menu.size === 0) menu.set(home.page.href, undefined);
  if (menu.size > limits.maxPages) return tooLarge(menu.size, limits);

  const sitemap = await readSitemap(location, fetcher, true);
  if (!sitemap.ok && (sitemap.reason === "blocked" || sitemap.reason === "robots")) {
    skipped.push({ sourcePath: "sitemap.xml", href: null, detail: sitemapAddress(location), message: "The site did not let Doxa read its sitemap, so pages that no menu lists were not copied." });
  }
  const unlisted = sitemap.ok ? sitemap.hrefs.filter((href) => !menu.has(href) && href !== home.page.href) : [];
  const total = menu.size + unlisted.length;
  if (total > limits.maxPages) return tooLarge(total, limits);

  // Mintlify serves the pages of no menu too; the repository has their files outside docs.json.
  if (!(await pages.fetch([...menu.keys(), ...unlisted]))) return blockedFailure(location);
  const reader = new PageCollector(location, skipped, menu);
  for (const href of menu.keys()) reader.add(href, pages.result(href), pages.page(href), "menu");
  for (const href of unlisted) reader.add(href, pages.result(href), pages.page(href), "sitemap");
  if (!(await followLinks(reader, pages, limits))) return blockedFailure(location);
  const specs = await readSpecFiles(reader.specPaths(home.page.docsConfig), location, fetcher);
  if (!specs.ok) return blockedFailure(location);
  skipped.push(...specs.skipped);

  const files = { ...specs.files, ...reader.files };
  files[CONFIG_PATH] = buildDocsJson({
    nav,
    docsConfig: home.page.docsConfig,
    pathOf: (href) => reader.pathOf(href),
    link: (address) => repositoryLink(address, location),
    image: (address) => reader.images.token(address, finalUrl.href),
    redirects: reader.redirects,
  });
  const site: SiteFiles = {
    tool: "mintlify",
    files,
    images: reader.images.addresses,
    imageFolder: IMAGE_FOLDER,
    imageLinks: "root",
    pageHrefs: reader.pageHrefs,
    skipped,
  };
  return { ok: true, site };
}

/** Turns the fetched pages into files, and notes each page that it could not copy. */
class PageCollector {
  readonly files: Record<string, string> = {};
  readonly pageHrefs: Record<string, string> = {};
  readonly images: SiteImages;
  private readonly paths = new Map<string, string>();
  private readonly location: SiteLocation;
  private readonly skipped: DocsImportReportItem[];
  private readonly menu: ReadonlyMap<string, string | undefined>;

  constructor(location: SiteLocation, skipped: DocsImportReportItem[], menu: ReadonlyMap<string, string | undefined>) {
    this.location = location;
    this.skipped = skipped;
    this.menu = menu;
    this.images = new SiteImages(location);
  }

  /** Addresses that opened another page: `{ source, destination }` as in `docs.json`. */
  readonly redirects: { source: string; destination: string }[] = [];
  private readonly aliases = new Map<string, string>();

  /** The file path of a copied page, without the extension. A menu entry that opened another page names that page. */
  pathOf(href: string): string | null {
    const target = this.aliases.get(href);
    return this.paths.get(href) ?? (target === undefined ? undefined : this.paths.get(target)) ?? null;
  }

  private readonly links: string[] = [];
  private readonly seenLinks = new Set<string>();
  private readonly specs = new Set<string>();
  private hasUnnamedSpec = false;

  /**
   * The spec files of the copied API pages. A page that does not name its file
   * takes the specs of the config, as Mintlify does.
   */
  specPaths(docsConfig: Record<string, unknown>): Set<string> {
    if (!this.hasUnnamedSpec) return this.specs;
    const configured = configuredSpecSources(docsConfig).map((source) => source.replace(/^\/+/, ""));
    return new Set([...this.specs, ...configured]);
  }

  private noteSpec(page: MintlifyPageData): void {
    if (!isOpenApiPage(page)) return;
    if (page.openApi?.file) this.specs.add(page.openApi.file.replace(/^\/+/, ""));
    else this.hasUnnamedSpec = true;
  }

  /** The links of the copied pages since the last call, each once. */
  takeLinks(): string[] {
    return this.links.splice(0);
  }

  skipLinked(count: number, maxPages: number): void {
    this.skipped.push({ sourcePath: "docs.json", href: null, detail: `${count} linked pages`, message: `Pages link to these pages, but the site has more than ${maxPages} pages, so they were not copied.` });
  }

  /**
   * `source` is where the reader found the href. A link to a page that does
   * not exist is a broken link of the page, which the converter reports.
   */
  add(href: string, result: SiteTextResult | undefined, parsed: MintlifyPageResult | undefined, source: "menu" | "sitemap" | "link"): void {
    const skip = (message: string): void => {
      this.skipped.push({ sourcePath: href, href: null, detail: href, message });
    };
    if (!result) return skip(FETCH_MESSAGES.no_answer);
    if (!result.ok) return source === "link" && result.reason === "not_found" ? undefined : skip(result.reason === "blocked" ? FETCH_MESSAGES.http_error : FETCH_MESSAGES[result.reason]);
    if (!parsed?.ok) return source === "link" ? undefined : skip("This address did not answer with a Mintlify page, so it was not copied.");
    const { page } = parsed;
    if (page.href !== href) {
      // The address leads to another page, as a redirect of the site does: the repository has it in `redirects`.
      this.redirects.push({ source: href, destination: page.href });
      this.aliases.set(href, page.href);
      if (this.menu.has(page.href) || this.paths.has(page.href)) return;
      return this.addPage(page.href, result.finalUrl, page);
    }
    this.addPage(href, result.finalUrl, page);
  }

  private addPage(href: string, pageUrl: string, page: MintlifyPageData): void {
    const skip = (message: string): void => {
      this.skipped.push({ sourcePath: href, href: null, detail: href, message });
    };
    if (isOtherApiPage(page)) return skip("Doxa does not copy this kind of API page from a live site yet. Import the repository to get it.");
    const path = virtualPath(href, page.fileLocation);
    if (path === null || Object.hasOwn(this.files, `${path}.mdx`) || path.startsWith(`${IMAGE_FOLDER}/`)) {
      return skip("The address of this page is not a file path that Doxa can keep, so it was not copied.");
    }
    const file = `${path}.mdx`;
    const content = pageContent(page, pageUrl, this.location, this.images, this.menu.get(href));
    if (!content.ok) return skip(content.message);
    this.files[file] = content.content;
    this.pageHrefs[file] = href;
    this.paths.set(href, path);
    this.noteSpec(page);
    for (const issue of content.issues) this.skipped.push({ sourcePath: file, href, detail: issue.detail, message: issue.message });
    for (const link of content.links) {
      if (this.seenLinks.has(link)) continue;
      this.seenLinks.add(link);
      this.links.push(link);
    }
  }
}

/** Links lead to more pages than menu and sitemap list. A few rounds follow them. */
const MAX_LINK_ROUNDS = 4;

/**
 * Some pages are in no menu and not in the sitemap, but pages link to them.
 * The reader follows the links of the copied pages to them, within the page
 * limit. False when the site blocked a page.
 */
async function followLinks(reader: PageCollector, pages: PageCache, limits: SiteReadLimits): Promise<boolean> {
  for (let round = 0; round < MAX_LINK_ROUNDS; round += 1) {
    const linked = reader.takeLinks().filter((href) => !pages.has(href));
    const room = limits.maxPages - pages.size;
    if (linked.length === 0) return true;
    if (room <= 0) {
      reader.skipLinked(linked.length, limits.maxPages);
      return true;
    }
    if (linked.length > room) reader.skipLinked(linked.length - room, limits.maxPages);
    const batch = linked.slice(0, room);
    if (!(await pages.fetch(batch))) return false;
    for (const href of batch) reader.add(href, pages.result(href), pages.page(href), "link");
  }
  return true;
}

function tooLarge(pageCount: number, limits: SiteReadLimits): SiteReadResult {
  return { ok: false, code: "site_too_large", message: `This site has ${pageCount} pages or more. Doxa reads at most ${limits.maxPages} pages from a live site.` };
}

/** An API page that no OpenAPI operation and no `api` line describes, such as an AsyncAPI channel. */
function isOtherApiPage(page: MintlifyPageData): boolean {
  return page.pageType !== "default" && !isOpenApiPage(page) && page.metadata.api === undefined;
}

function isOpenApiPage(page: MintlifyPageData): boolean {
  return typeof page.metadata.openapi === "string";
}

function startFailure(result: Extract<SiteTextResult, { ok: false }>, host: string): SiteReadResult {
  if (result.reason === "blocked") return blockedFailure({ origin: `https://${host}`, basePath: "" });
  if (result.reason === "not_found") return { ok: false, code: "docs_not_found", message: `${host} answered that this page does not exist.` };
  return { ok: false, code: "docs_site_unreadable", message: `${host} did not send this page (${result.status ?? result.reason}).` };
}

function blockedFailure(location: SiteLocation): SiteReadResult {
  const host = new URL(location.origin).host;
  return {
    ok: false,
    code: "docs_site_blocked",
    message: `${host} refused the Doxa reader. Allow the DoxaImporter user agent on the site, or paste the GitHub link of the docs instead.`,
  };
}
