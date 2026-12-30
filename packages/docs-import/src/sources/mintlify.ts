import { OPERATION_METHODS, type SpecRegistry } from "../openapi/spec";
import { readKeywords, readPageSource } from "../page-source";
import { PagePathAllocator } from "../paths";
import { buildRedirects, type SourceRedirect } from "../redirects";
import { reportedIcon, type ImportReport } from "../report";
import { basename, dirname, isMarkdownPath, joinPath, withoutMarkdownExtension, type Repository } from "../repository";
import type { OperationReference, PagePlan, SitePlan } from "../site-plan";
import { humanizeSlug, isRecord, readString } from "../text";
import { tabSectionSlugs } from "./tab-sections";
import type { ConvertedNavNode, ConvertedSection } from "../types";
import { createIgnore } from "./ignore-file";
import { parseLooseJson, resolveReferences } from "./loose-json";
import { readBranding } from "./mintlify-branding";
import { readSiteLinks } from "./mintlify-links";
import { configuredSpecSources, pagesOf, readNavigation, type MintlifyItem, type MintlifyNavigation, type MintlifyTab } from "./mintlify-navigation";
import { finishNavigation, reportPathChange } from "./shared";

/** One Mintlify site: a folder with `docs.json` or `mint.json`. */
export interface MintlifySite {
  root: string;
  configPath: string;
  config: Record<string, unknown>;
  navigation: MintlifyNavigation;
  pageCount: number;
}

/** All Mintlify sites of a repository, the best one first. */
export function findMintlifySites(repository: Repository): MintlifySite[] {
  const sites = new Map<string, MintlifySite>();
  for (const path of repository.files.keys()) {
    if (!/(?:^|\/)(?:docs|mint)\.json$/.test(path)) continue;
    const root = dirname(path);
    const read = (file: string, folder: string) => {
      const joined = [joinPath(folder, file), joinPath(root, file)].find((candidate) => candidate !== null && repository.files.has(candidate));
      return joined ? { value: parseLooseJson(repository.files.get(joined)!), folder: dirname(joined) } : undefined;
    };
    const config = resolveReferences(parseLooseJson(repository.files.get(path)!), root, read);
    if (!isRecord(config) || (!isRecord(config.navigation) && !Array.isArray(config.navigation))) continue;
    // `docs.json` replaced `mint.json`, and some sites still have both.
    if (sites.has(root) && basename(path) === "mint.json") continue;
    const navigation = readNavigation(config);
    const pageCount = repository.filesBelow(root).filter(isMarkdownPath).length;
    if (pageCount > 0 || navigation.tabs.length > 0) sites.set(root, { root, configPath: path, config, navigation, pageCount });
  }
  const depth = (site: MintlifySite) => (site.root ? site.root.split("/").length : 0);
  return [...sites.values()].sort((a, b) => depth(a) - depth(b) || b.pageCount - a.pageCount);
}

/** True when the menu lists pages and none of them exists. */
export function isStaleNavigation(repository: Repository, site: MintlifySite): boolean {
  const pages = site.navigation.tabs.flatMap((tab) => pagesOf(tab.items));
  return pages.length > 0 && pages.every((page) => findPageFile(repository, site.root, page) === undefined);
}

/** The specs that the config names, for a page that names only a method and a path. */
export function mintlifySpecs(repository: Repository, site: MintlifySite): string[] {
  return configuredSpecSources(site.config).flatMap((source) => findSpec(repository, site.root, source) ?? []);
}

export function planMintlifySite(repository: Repository, site: MintlifySite, specs: SpecRegistry, report: ImportReport): SitePlan {
  const builder = new MintlifySiteBuilder(repository, site, specs, report);
  const tabs = builder.build();
  const { pages, moved } = builder;
  reportNavigation(site, report);

  const redirects = buildRedirects([...moved, ...readRedirects(site, report)], pages, report);
  const root = redirects.redirects.find((redirect) => redirect.from === "/")?.to;
  const { sections, homePage } = createSections(tabs, pages, root);
  return {
    tool: "mintlify",
    docsPath: site.root,
    pages,
    sections: finishNavigation(sections),
    redirects: redirects.redirects,
    oldPaths: redirects.oldPaths,
    ...(homePage && homePage !== "/" ? { homePage } : {}),
    branding: readBranding(repository, site.root, site.configPath, site.config, report),
    links: readSiteLinks({ site, report, resolve: (path) => findPage(pages, redirects.redirects, path) }),
  };
}

/** The page at an address of the old site, which can also be a redirect. */
function findPage(pages: readonly PagePlan[], redirects: SitePlan["redirects"], address: string): string | undefined {
  const path = `/${address.replace(/[?#].*$/, "").replace(/^\/+|\/+$/g, "")}`.toLowerCase();
  const at = (href: string) => pages.find((page) => [page.href, ...page.oldPaths].some((known) => known.toLowerCase() === href))?.href;
  const redirected = redirects.find(({ from }) => from.toLowerCase() === path)?.to;
  return at(path) ?? (redirected ? at(redirected.toLowerCase()) : undefined) ?? (path === "/" ? "/" : undefined);
}

interface TabPlan {
  title?: string;
  nodes: ConvertedNavNode[];
}

/** Turns the navigation and the files into pages and one sidebar list for each tab. */
class MintlifySiteBuilder {
  readonly pages: PagePlan[] = [];
  readonly moved: SourceRedirect[] = [];
  private readonly repository: Repository;
  private readonly site: MintlifySite;
  private readonly specs: SpecRegistry;
  private readonly report: ImportReport;
  private readonly allocator = new PagePathAllocator();
  private readonly byFile = new Map<string, { page: PagePlan; navTitle: string; isHidden: boolean } | null>();
  private readonly oldPaths = new Set<string>();
  /** The tab that lists each page first, by href. */
  private readonly listed = new Map<string, string | undefined>();
  private currentTab: string | undefined;
  private readonly isIgnored: (path: string) => boolean;

  constructor(repository: Repository, site: MintlifySite, specs: SpecRegistry, report: ImportReport) {
    this.repository = repository;
    this.site = site;
    this.specs = specs;
    this.report = report;
    this.isIgnored = createIgnore(repository.files.get(joinPath(site.root, ".mintignore") ?? "") ?? "");
  }

  build(): TabPlan[] {
    const { navigation } = this.site;
    const source = navigation.tabs.length > 0 ? navigation.tabs : [{ items: this.itemsFromFolders() }];
    const tabs = source.map((tab: MintlifyTab): TabPlan => {
      const nodes: ConvertedNavNode[] = [];
      this.currentTab = tab.title;
      tab.items.forEach((item) => this.addItem(item, 0, nodes, false));
      return { ...(tab.title ? { title: tab.title } : {}), nodes };
    });
    // Mintlify also serves the pages that no menu lists.
    for (const path of this.pageFiles()) this.addFile(path);
    return tabs.filter((tab) => tab.nodes.some((node) => "href" in node));
  }

  /** `level` is the depth of a page here. The nodes stand as below the heading of their tab. */
  private addItem(item: MintlifyItem, level: number, nodes: ConvertedNavNode[], isHidden: boolean): void {
    if (item.kind === "group") {
      const isHiddenGroup = isHidden || item.isHidden;
      const start = nodes.length;
      // In a group, the page of a nested group holds the other pages. A group at the top needs its heading.
      if (item.root && level > 0) this.addItem({ kind: "page", path: item.root }, level, nodes, isHiddenGroup);
      if (nodes.length === start && !isHiddenGroup) nodes.push({ heading: item.title, ...this.groupIcon(item), depth: level + 1 });
      if (item.root && level === 0) this.addItem({ kind: "page", path: item.root }, level + 1, nodes, isHiddenGroup);
      for (const child of item.items) this.addItem(child, level + 1, nodes, isHiddenGroup);
      return;
    }
    if (item.kind === "openapi") {
      this.addOperations(item, level, isHidden ? [] : nodes);
      return;
    }
    const file = findPageFile(this.repository, this.site.root, item.path);
    if (!file) {
      this.report.brokenLinks.add({ sourcePath: this.site.configPath, href: null, detail: item.path, message: "The navigation names a page that does not exist." });
      return;
    }
    const entry = this.addFile(file);
    if (!entry || isHidden || entry.isHidden) return;
    // One page can stand in two menus. Doxa shows it in the first: the
    // dashboard edits each page at one place in the navigation.
    if (this.listed.has(entry.page.href)) {
      const first = this.listed.get(entry.page.href);
      if (first !== this.currentTab && this.currentTab) {
        this.report.skipped.add({
          sourcePath: entry.page.sourcePath,
          href: entry.page.href,
          detail: `Tab ${this.currentTab}`,
          message: `The old site also lists this page in this tab. Doxa lists it once, in ${first ? `the tab ${first}` : "the first tab"}.`,
        });
      }
      return;
    }
    this.listed.set(entry.page.href, this.currentTab);
    nodes.push(pageNode(entry.page, entry.navTitle, level));
  }

  /** The icon of a group heading. The report names an icon that Doxa does not have. */
  private groupIcon(item: Extract<MintlifyItem, { kind: "group" }>): { icon?: string } {
    const icon = reportedIcon(item.icon, this.report, this.site.configPath, null);
    return icon ? { icon } : {};
  }

  /** The Markdown files that are pages: not the snippets, and not the files for contributors. */
  private pageFiles(): string[] {
    const { root, navigation } = this.site;
    const languages = navigation.otherLanguages.map(({ name }) => name);
    const languagePages = new Set(navigation.otherLanguages.flatMap(({ pages }) => pages.map((page) => page.replace(/^\/+/, ""))));
    return this.repository.filesBelow(root).filter((path) => {
      if (!isMarkdownPath(path)) return false;
      const relative = root ? path.slice(root.length + 1) : path;
      if (/^(?:_?snippets)\/|(?:^|\/)[._]/i.test(relative)) return false;
      if (/(?:^|\/)(?:readme|license|changelog|contributing|code_of_conduct|security)\.mdx?$/i.test(relative) && !/\/.*\.mdx$/i.test(relative)) return false;
      if (languages.includes(relative.split("/")[0]!) || languagePages.has(withoutMarkdownExtension(relative))) return false;
      return !this.isIgnored(relative);
    });
  }

  private itemsFromFolders(): MintlifyItem[] {
    const root: MintlifyItem[] = [];
    const folders = new Map<string, MintlifyItem[]>([["", root]]);
    const itemsOf = (folder: string): MintlifyItem[] => {
      const known = folders.get(folder);
      if (known) return known;
      const items: MintlifyItem[] = [];
      folders.set(folder, items);
      itemsOf(dirname(folder)).push({ kind: "group", title: humanizeSlug(basename(folder)), items, isHidden: false });
      return items;
    };
    const { root: docsRoot } = this.site;
    const paths = this.pageFiles().map((path) => (docsRoot ? path.slice(docsRoot.length + 1) : path));
    const rank = (path: string) => (/^(?:index|introduction|overview)$/i.test(withoutMarkdownExtension(basename(path))) ? 0 : 1);
    paths.sort((a, b) => dirname(a).localeCompare(dirname(b)) || rank(a) - rank(b) || a.localeCompare(b));
    for (const path of paths) itemsOf(dirname(path)).push({ kind: "page", path });
    return root;
  }

  private addFile(file: string): { page: PagePlan; navTitle: string; isHidden: boolean } | null {
    const known = this.byFile.get(file);
    if (known !== undefined) return known;
    const { data, body, heading } = readPageSource(this.repository.files.get(file)!, { keepHeading: (own, title) => comparable(own) !== comparable(title) });
    const name = withoutMarkdownExtension(basename(file));
    const external = readString(data.url);
    if (external && /^https?:/i.test(external)) {
      this.report.skipped.add({ sourcePath: file, href: null, detail: external, message: "This entry only opens another site. Add the link to the navbar or to a page." });
      this.byFile.set(file, null);
      return null;
    }
    if (data.groups !== undefined) {
      // Everybody can read the new site, so a page for some readers must not get on it.
      this.report.skipped.add({ sourcePath: file, href: null, detail: "groups", message: "Only some signed-in readers can open this page, so it was not imported." });
      this.byFile.set(file, null);
      return null;
    }

    const relative = this.site.root ? file.slice(this.site.root.length + 1) : file;
    const path = `/${withoutMarkdownExtension(relative)}`;
    const folderPath = /\/index$/i.test(path) ? path.slice(0, -"/index".length) || "/" : null;
    const hasFolderPage = folderPath !== null && folderPath !== "/" && this.findExactPage(folderPath) !== undefined;
    const operation = this.readOperation(data);
    const operationTitle = operation && !readString(data.title) ? this.specs.find(operation)?.title : undefined;
    const title = readString(data.title) ?? heading ?? operationTitle ?? readString(data.sidebarTitle) ?? humanizeSlug(name === "index" ? basename(dirname(file)) || name : name);
    const description = readString(data.description);
    const icon = reportedIcon(data.icon, this.report, file, null);
    const keywords = readKeywords(data.keywords);
    const layout = pageLayout(data.mode);
    const rulePaths = folderPath !== null && !hasFolderPage ? [folderPath, path] : [path];
    const page = this.addPage(withLiveHref(rulePaths, this.repository.pageHrefs.get(file)), {
      sourcePath: file,
      title,
      body,
      ...(description ? { description } : {}),
      ...(icon ? { icon } : {}),
      ...(keywords ? { keywords } : {}),
      ...(layout ? { layout } : {}),
      ...(operation ? { operation } : {}),
    });
    const label = readString(data.tag) ?? (data.deprecated === true ? "deprecated" : undefined);
    if (label) this.report.skipped.add({ sourcePath: file, href: page.href, detail: label, message: "The Doxa sidebar has no labels beside a page, so this one was left out." });
    const entry = { page, navTitle: readString(data.sidebarTitle) ?? title, isHidden: data.hidden === true || data.hidden === "true" };
    this.byFile.set(file, entry);
    return entry;
  }

  private findExactPage(path: string): string | undefined {
    return [".mdx", ".md"].map((suffix) => joinPath(this.site.root, path + suffix)!).find((file) => this.repository.files.has(file));
  }

  /** The first path is the address of the page. The others lead to it. */
  private addPage(oldPaths: string[], page: Omit<PagePlan, "href" | "oldPaths">): PagePlan {
    const allocated = this.allocator.allocate(oldPaths[0]!);
    reportPathChange(this.report, page.sourcePath, oldPaths[0]!, allocated);
    for (const from of oldPaths) {
      this.oldPaths.add(from);
      this.moved.push({ from, to: allocated.href, sourcePath: page.sourcePath });
    }
    const plan = { ...page, href: allocated.href, oldPaths };
    this.pages.push(plan);
    return plan;
  }

  /** `openapi: "GET /users"`, `openapi: "spec.json GET /users"`, `openapi: "WEBHOOK /plant/webhook"` or `api: "GET https://api.example.com/users"`. */
  private readOperation(data: Record<string, unknown>): OperationReference | undefined {
    const line = readString(data.openapi) ?? readString(data.api);
    const match = line ? OPERATION_LINE.exec(line.replace(/\s+/g, " ")) : null;
    if (!match) return undefined;
    const method = match[2]!.toUpperCase();
    const [, server, urlPath] = /^(https?:\/\/[^/]+)(\/.*)?$/i.exec(match[3]!) ?? [];
    const spec = match[1] ? findSpec(this.repository, this.site.root, match[1]) : undefined;
    const base = server ?? (data.openapi === undefined ? this.apiServer() : undefined);
    return { method, path: server ? (urlPath ?? "/") : match[3]!, ...(spec ? { spec } : {}), ...(base ? { server: base } : {}) };
  }

  private apiServer(): string | undefined {
    const { api } = this.site.config;
    if (!isRecord(api)) return undefined;
    const value = isRecord(api.mdx) ? (api.mdx.server ?? api.baseUrl) : api.baseUrl;
    return readString(Array.isArray(value) ? value[0] : value)?.replace(/\/+$/, "");
  }

  /** Pages for the operations of a spec that have no file of their own. */
  private addOperations(item: Extract<MintlifyItem, { kind: "openapi" }>, level: number, nodes: ConvertedNavNode[]): void {
    const spec = findSpec(this.repository, this.site.root, item.source);
    if (!spec) {
      this.report.skipped.add({
        sourcePath: this.site.configPath,
        href: null,
        detail: item.source,
        message: /^https?:/i.test(item.source)
          ? "This API spec is on another server, so its endpoint pages were not made. Add the file to the repository to import them."
          : "This API spec does not exist in the source, so its endpoint pages were not made.",
      });
      return;
    }
    const directory = (item.directory ?? "api-reference").replace(/^\/+|\/+$/g, "");
    let lastTag: string | undefined;
    for (const operation of this.sortedByTag(spec)) {
      if (item.operation && (operation.method !== item.operation.method || operation.path !== item.operation.path)) continue;
      if (operation.isHidden) continue;
      if (!item.operation && operation.tag !== lastTag) {
        lastTag = operation.tag;
        if (lastTag) nodes.push({ heading: lastTag, depth: level + 1 });
      }
      const name = mintlifySlug(operation.title ?? `${operation.method.toLowerCase()}-${operation.path}`);
      const path = `/${[directory, ...(operation.tag ? [mintlifySlug(operation.tag)] : []), name].join("/")}`;
      let unique = operation.href ?? path;
      for (let count = 1; this.oldPaths.has(unique); count += 1) unique = `${path}-${count}`;
      const title = operation.title ?? `${operation.method} ${operation.path}`;
      const page = this.addPage([unique], { sourcePath: spec, title, body: "", operation: { method: operation.method, path: operation.path, spec } });
      nodes.push(pageNode(page, title, item.operation || !operation.tag ? level : level + 1));
    }
  }

  private sortedByTag(spec: string): ReturnType<SpecRegistry["list"]> {
    const operations = this.specs.list(spec);
    const tags = [...new Set(operations.map((operation) => operation.tag))];
    return tags.flatMap((tag) => operations.filter((operation) => operation.tag === tag));
  }
}

function findPageFile(repository: Repository, root: string, path: string): string | undefined {
  const joined = joinPath(root, path.replace(/^\/+/, "").replace(/[?#].*$/, ""));
  if (joined === null) return undefined;
  for (const suffix of [".mdx", ".md", "", "/index.mdx", "/index.md"]) {
    const found = repository.findFile(joined + suffix);
    if (found && isMarkdownPath(found)) return found;
  }
  return undefined;
}

/**
 * For a page read from the live site, its old URL comes first, so the page
 * keeps it. The paths of the file rules still lead to it. A URL that the rules
 * give already keeps their order, as for a repository.
 */
function withLiveHref(paths: string[], liveHref: string | undefined): string[] {
  if (!liveHref?.startsWith("/") || paths.some((path) => path.toLowerCase() === liveHref.toLowerCase())) return paths;
  return [liveHref, ...paths];
}

/**
 * The Doxa layout of a Mintlify page mode. `custom` draws the page alone, as
 * `landing` does. `wide` and `center` drop the table of contents, as `wide` does.
 */
function pageLayout(mode: unknown): PagePlan["layout"] {
  switch (readString(mode)?.toLowerCase()) {
    case "custom": return "landing";
    case "wide":
    case "center": return "wide";
    default: return undefined;
  }
}

function pageNode(page: PagePlan, title: string, level: number): ConvertedNavNode {
  return { title, href: page.href, ...(page.icon ? { icon: page.icon } : {}), ...(level > 0 ? { depth: level } : {}) };
}

function comparable(title: string): string {
  return title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

/** The file name that Mintlify makes for an endpoint. */
function mintlifySlug(text: string): string {
  return text
    .replaceAll(" ", "-")
    .replace(/\{[^{}]*\}/g, "-")
    .replace(/^-|-$/g, "")
    .replace(/[{}(),.'\n/]/g, "")
    .replace(/--/g, "-")
    .toLowerCase();
}

/** A spec by its path, or by its file name as in `openapi: "v1-openapi GET /users"`. */
function findSpec(repository: Repository, root: string, source: string): string | undefined {
  if (/^https?:/i.test(source)) return undefined;
  const path = joinPath(root, source.replace(/^\/+/, ""));
  for (const suffix of ["", ".json", ".yaml", ".yml"]) {
    const found = path === null ? undefined : repository.findFile(path + suffix);
    if (found && repository.files.has(found)) return found;
  }
  const name = basename(source).replace(/\.(?:json|ya?ml)$/i, "").toLowerCase();
  return repository
    .filesBelow(root)
    .find((file) => /\.(?:json|ya?ml)$/i.test(file) && basename(file).replace(/\.(?:json|ya?ml)$/i, "").toLowerCase() === name);
}

/** `[spec] METHOD path` of an `openapi:` or `api:` line. */
const OPERATION_LINE = new RegExp(`^(?:(.+?)\\s+)?(${OPERATION_METHODS})\\s+(\\S+)$`, "i");

/**
 * The tab with the home page is the default section. Every other tab is a
 * section of its own (`tabSectionSlugs`). A tab without a title or a path of
 * its own joins the default section.
 */
function createSections(tabs: readonly TabPlan[], pages: readonly PagePlan[], rootTarget: string | undefined): { sections: ConvertedSection[]; homePage?: string } {
  const hrefsOf = (tab: TabPlan) => tab.nodes.flatMap((node) => ("href" in node ? [node.href] : []));
  const first = tabs.length > 0 ? hrefsOf(tabs[0]!)[0] : undefined;
  const homePage = pages.find((page) => page.href === "/")?.href ?? pages.find((page) => page.href === rootTarget)?.href ?? first ?? pages[0]?.href;
  const homeTab = tabs.find((tab) => hrefsOf(tab).includes(homePage ?? "")) ?? tabs[0];
  const others = tabs.filter((tab) => tab !== homeTab);
  const slugs = tabSectionSlugs(others, homeTab?.nodes);

  const sections: ConvertedSection[] = [];
  const sectioned = new Set<TabPlan>();
  others.forEach((tab, index) => {
    const slug = slugs[index];
    if (!slug) return;
    sections.push({ slug, label: tab.title ?? humanizeSlug(slug), nodes: withoutTabLevel(tab.nodes) });
    sectioned.add(tab);
  });
  const defaults = tabs.filter((tab) => !sectioned.has(tab));
  const isAlone = defaults.length === 1;
  const nodes = defaults.flatMap((tab) => (isAlone || !tab.title ? withoutTabLevel(tab.nodes) : [{ heading: tab.title }, ...tab.nodes]));
  const label = (isAlone ? defaults[0]!.title : homeTab?.title) ?? "Documentation";
  return { sections: [{ slug: "default", label, nodes }, ...sections], ...(homePage ? { homePage } : {}) };
}

/** The nodes of a tab that shows no heading of its own. */
function withoutTabLevel(nodes: readonly ConvertedNavNode[]): ConvertedNavNode[] {
  return nodes.map((node) => ("spacer" in node ? node : { ...node, depth: Math.max(0, (node.depth ?? 0) - 1) }));
}

function reportNavigation(site: MintlifySite, report: ImportReport): void {
  const { iconCount, otherLanguages, otherVersions } = site.navigation;
  const add = (detail: string, message: string) => report.skipped.add({ sourcePath: site.configPath, href: null, detail, message });
  if (iconCount > 0) add(`${iconCount} tab ${iconCount === 1 ? "icon" : "icons"}`, "The Doxa section tabs show no icons. Groups and pages keep theirs.");
  for (const { name, pages } of otherLanguages) add(`Language ${name}, ${pages.length} pages`, "Doxa sites have one language. Only the default one was imported.");
  for (const { name, pages } of otherVersions) add(`Version ${name}, ${pages.length} pages`, "The pages of this version keep their addresses, but the sidebar does not list them.");
}

function readRedirects(site: MintlifySite, report: ImportReport): SourceRedirect[] {
  const redirects: SourceRedirect[] = [];
  const { configPath, config, navigation } = site;
  for (const entry of Array.isArray(config.redirects) ? config.redirects : []) {
    if (!isRecord(entry)) continue;
    const source = readString(entry.source);
    const destination = readString(entry.destination);
    if (!source || !destination) continue;
    const skip = (message: string) => report.skipped.add({ sourcePath: configPath, href: null, detail: `${source} → ${destination}`, message });
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(destination)) {
      skip("Doxa redirects stay on the docs site. This one opens another site.");
      continue;
    }
    const from = wildcardPath(source);
    const to = wildcardPath(destination);
    if (!from || !to || (to.endsWith("/*") && !from.endsWith("/*"))) skip("Doxa supports a wildcard only at the end of a redirect.");
    else redirects.push({ from, to, sourcePath: configPath });
  }
  for (const { name } of navigation.otherLanguages) {
    if (/^[\w-]+$/.test(name) && navigation.otherLanguages.length > 0) redirects.push({ from: `/${name}/*`, to: "/*", sourcePath: configPath });
  }
  return redirects;
}

/** `/old/:slug*` → `/old/*`. Null for a pattern that Doxa has no form for. */
function wildcardPath(path: string): string | null {
  const clean = path.replace(/[?#].*$/, "").replace(/\/(?::[A-Za-z_]\w*[*+]?|\(\.\*\)|\*)$/, "/*");
  const base = clean.replace(/\/\*$/, "");
  return /[:*()]/.test(base) ? null : clean || "/";
}

