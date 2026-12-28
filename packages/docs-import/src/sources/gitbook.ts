import { decodePath } from "../links";
import { readPageSource, type PageSource } from "../page-source";
import { PagePathAllocator } from "../paths";
import { buildRedirects, type SourceRedirect } from "../redirects";
import { reportedIcon, type ImportReport } from "../report";
import {
  basename,
  dirname,
  isBelow,
  isMarkdownPath,
  joinPath,
  withoutMarkdownExtension,
  type Repository,
} from "../repository";
import { readYamlRecord } from "../frontmatter";
import type { PagePlan, PageTag, SitePlan } from "../site-plan";
import {
  cleanSource,
  gitbookSlug,
  humanizeSlug,
  isRecord,
  readString,
} from "../text";
import type { ConvertedNavNode } from "../types";
import { gitbookSiteSections, readGitbookSections } from "./gitbook-sections";
import { readGitbookTags } from "./gitbook-tags";
import { parseToc, type TocEntry } from "./gitbook-toc";
import { addSidebarLinks, finishNavigation, reportPathChange } from "./shared";

/** One GitBook space: a docs folder, with its table of contents when it has one. */
export interface GitbookSpace {
  /** The docs folder. */
  root: string;
  /** `.gitbook.yaml`, when the space has one. */
  configPath?: string;
  config: Record<string, unknown>;
  summaryPath?: string;
  readmePath?: string;
  pageCount: number;
}

/** All spaces of a repository, the best one first. */
export function findGitbookSpaces(repository: Repository): GitbookSpace[] {
  const site = sectionSpaces(repository);
  if (site) return [{ ...site[0]!.space, pageCount: site.reduce((count, part) => count + part.space.pageCount, 0) }];
  const spaces: GitbookSpace[] = [];
  const paths = [...repository.files.keys()];
  for (const path of paths) {
    if (/(?:^|\/)\.gitbook\.ya?ml$/i.test(path))
      spaces.push(readSpace(repository, path));
  }
  for (const path of paths) {
    if (
      !/(?:^|\/)summary\.md$/i.test(path) ||
      spaces.some((space) => space.summaryPath === path)
    )
      continue;
    const pageCount = countTocPages(repository, path);
    if (pageCount > 0)
      spaces.push(
        createSpace(repository, dirname(path), {}, { summaryPath: path }),
      );
  }
  if (spaces.length === 0) {
    const asset = [...paths, ...repository.images.keys()].find((path) =>
      /(?:^|\/)\.gitbook\//.test(path),
    );
    if (asset !== undefined)
      spaces.push(
        createSpace(
          repository,
          asset.slice(0, asset.search(/(?:^|\/)\.gitbook\//)),
          {},
          {},
        ),
      );
  }
  const depth = (space: GitbookSpace) =>
    space.root ? space.root.split("/").length : 0;
  return spaces
    .filter((space) => space.pageCount > 0)
    .sort(
      (a, b) =>
        Number(Boolean(b.summaryPath)) - Number(Boolean(a.summaryPath)) ||
        depth(a) - depth(b) ||
        b.pageCount - a.pageCount,
    );
}

function readSpace(repository: Repository, configPath: string): GitbookSpace {
  const config = readYamlRecord(cleanSource(repository.files.get(configPath)!));
  const folder = dirname(configPath);
  const rootSetting = readString(config.root) ?? ".";
  // The root is relative to the config file. Some configs give it from the repository root.
  const root =
    [joinPath(folder, rootSetting), joinPath("", rootSetting), folder].find(
      (path) => path !== null && repository.hasFolder(path),
    ) ?? folder;
  return createSpace(repository, root, config, { configPath });
}

function createSpace(
  repository: Repository,
  root: string,
  config: Record<string, unknown>,
  known: { configPath?: string; summaryPath?: string },
): GitbookSpace {
  const structure = isRecord(config.structure) ? config.structure : {};
  const find = (setting: unknown, fallback: string) => {
    for (const name of [readString(setting), fallback]) {
      const path = name ? joinPath(root, name) : null;
      const found = path === null ? undefined : repository.findFile(path);
      if (found && repository.files.has(found)) return found;
    }
    return undefined;
  };
  const summaryPath =
    known.summaryPath ?? find(structure.summary, "SUMMARY.md");
  const readmePath =
    find(structure.readme, "README.md") ??
    (summaryPath ? undefined : find(undefined, "index.md"));
  return {
    root,
    config,
    ...(known.configPath ? { configPath: known.configPath } : {}),
    ...(summaryPath ? { summaryPath } : {}),
    ...(readmePath ? { readmePath } : {}),
    pageCount: summaryPath
      ? countTocPages(repository, summaryPath)
      : repository.filesBelow(root).filter(isMarkdownPath).length,
  };
}

function countTocPages(repository: Repository, summaryPath: string): number {
  return parseToc(cleanSource(repository.files.get(summaryPath)!)).filter(
    (entry) =>
      entry.kind === "item" &&
      entry.target &&
      findTocFile(repository, dirname(summaryPath), entry.target),
  ).length;
}

function findTocFile(
  repository: Repository,
  folder: string,
  target: string,
): string | undefined {
  if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(target)) return undefined;
  const clean = target.replace(/[?#].*$/, "").replace(/^\/+/, "");
  for (const path of [clean, decodePath(clean)]) {
    const joined = joinPath(folder, path);
    if (joined === null) continue;
    for (const suffix of ["", "/README.md", ".md"]) {
      const found = repository.findFile(joined + suffix);
      if (found && isMarkdownPath(found)) return found;
    }
  }
  return undefined;
}

/** The spaces of the site sections of a live GitBook site, the root one first. Null for one space. */
function sectionSpaces(
  repository: Repository,
): { space: GitbookSpace; title: string }[] | null {
  const sections = readGitbookSections(repository);
  if (!sections) return null;
  return sections.map(({ folder, title }) => {
    const configPath = repository.findFile(
      folder ? `${folder}/.gitbook.yaml` : ".gitbook.yaml",
    );
    const space = configPath
      ? readSpace(repository, configPath)
      : createSpace(repository, folder, {}, {});
    return { space: { ...space, root: folder }, title };
  });
}

export function planGitbookSite(
  repository: Repository,
  space: GitbookSpace,
  report: ImportReport,
): SitePlan {
  const configPath = space.configPath ?? space.summaryPath ?? "";
  const sections = sectionSpaces(repository);
  const allocator = new PagePathAllocator();
  // The site sections of a live site share one address space, so they share the allocator.
  const parts = (
    sections && sections[0]!.space.root === space.root
      ? sections
      : [{ space, title: "Documentation" }]
  ).map((part) => ({
    ...part,
    builder: buildSpace(repository, part.space, report, allocator),
  }));
  const builder = parts[0]!.builder;

  const pages = parts.flatMap((part) => part.builder.pages);
  const moved = parts.flatMap((part) => part.builder.moved);
  const { redirects, oldPaths } = buildRedirects(
    [...moved, ...readRedirects(space, builder, configPath)],
    pages,
    report,
  );
  const summaries = new Set(parts.map((part) => part.space.summaryPath));
  if (space.summaryPath) reportUnlisted(repository, space, pages, report, summaries);
  const home = pages.find((page) => page.href === "/") ?? pages[0];
  const links = addSidebarLinks(
    [],
    parts.flatMap((part) => part.builder.externalLinks),
    report,
    space.summaryPath ?? "",
  );
  return {
    tool: "gitbook",
    docsPath: space.root,
    pages,
    sections: finishNavigation(
      parts.length === 1
        ? [{ slug: "default", label: "Documentation", nodes: builder.nodes }]
        : gitbookSiteSections(
            parts.map((part) => ({ title: part.title, nodes: part.builder.nodes })),
          ),
    ),
    redirects,
    oldPaths,
    ...(home && home.href !== "/" ? { homePage: home.href } : {}),
    ...(links.length > 0
      ? { links: { navbar: { links }, footer: { groups: [], socials: {} } } }
      : {}),
    branding: {
      name: siteName(repository, space, home),
      ...(readString(space.config.description)
        ? { description: readString(space.config.description)! }
        : {}),
    },
  };
}

function buildSpace(
  repository: Repository,
  space: GitbookSpace,
  report: ImportReport,
  allocator: PagePathAllocator,
): GitbookSiteBuilder {
  const entries = space.summaryPath
    ? parseToc(cleanSource(repository.files.get(space.summaryPath)!))
    : tocFromFolders(repository, space);
  const builder = new GitbookSiteBuilder(repository, space, report, allocator);
  builder.addReadme(entries);
  entries.forEach((entry) => builder.add(entry));
  return builder;
}

function siteName(
  repository: Repository,
  space: GitbookSpace,
  home: PagePlan | undefined,
): string {
  const { data, heading } = readPageSource(
    home?.href === "/" ? repository.files.get(home.sourcePath)! : "",
  );
  // The table of contents often calls the home page "Welcome", and its heading names the product.
  const title = readString(data.title) ?? heading ?? "";
  const isName =
    title.length > 0 &&
    title.length <= 40 &&
    !/^(?:introduction|intro|welcome|overview|read ?me|home|index|about|getting started|get started|start here|what is)\b/i.test(
      title,
    );
  return (
    readString(space.config.title) ??
    (isName ? title : humanizeSlug(repository.name.split("/").at(-1) ?? "Docs"))
  );
}

function reportUnlisted(
  repository: Repository,
  space: GitbookSpace,
  pages: readonly PagePlan[],
  report: ImportReport,
  summaries: ReadonlySet<string | undefined>,
): void {
  const used = new Set(pages.map((page) => page.sourcePath));
  const count = repository
    .filesBelow(space.root)
    .filter(
      (path) =>
        isMarkdownPath(path) &&
        !used.has(path) &&
        !summaries.has(path) &&
        !/(?:^|\/)\./.test(path),
    ).length;
  if (count === 0) return;
  report.skipped.add({
    sourcePath: space.summaryPath!,
    href: null,
    detail: `${count} Markdown ${count === 1 ? "file" : "files"}`,
    message:
      "These files are not in the table of contents, so GitBook does not publish them.",
  });
}

function readRedirects(
  space: GitbookSpace,
  builder: GitbookSiteBuilder,
  configPath: string,
): SourceRedirect[] {
  if (!isRecord(space.config.redirects)) return [];
  return Object.entries(space.config.redirects).flatMap(([from, value]) => {
    const to = readString(value);
    if (!to) return [];
    const target = builder.findTarget(to);
    if (target) return [{ from, to: target, sourcePath: configPath }];
    builder.report.skipped.add({
      sourcePath: configPath,
      href: null,
      detail: `${from} → ${to}`,
      message: /^https?:/i.test(to)
        ? "Doxa redirects stay on the docs site. This one opens another site."
        : "The target of this redirect does not exist in the source.",
    });
    return [];
  });
}

interface Ancestor {
  /** The path that the children start with. */
  path: string;
}

/** Turns the table of contents into pages and navigation, with the URL rule of GitBook. */
class GitbookSiteBuilder {
  readonly pages: PagePlan[] = [];
  readonly nodes: ConvertedNavNode[] = [];
  readonly moved: SourceRedirect[] = [];
  readonly externalLinks: { title: string; url: string }[] = [];
  readonly report: ImportReport;
  private readonly repository: Repository;
  private readonly space: GitbookSpace;
  private readonly tags: Map<string, PageTag>;
  private readonly allocator: PagePathAllocator;
  private readonly oldPaths = new Set<string>();
  private readonly byFile = new Map<string, PagePlan>();
  private readonly ancestors: Ancestor[] = [];
  /** Entries without a page that no page follows yet. */
  private readonly openParents: string[] = [];
  private groupPath = "";

  constructor(
    repository: Repository,
    space: GitbookSpace,
    report: ImportReport,
    allocator: PagePathAllocator,
  ) {
    this.repository = repository;
    this.space = space;
    this.allocator = allocator;
    this.tags = readGitbookTags(repository, space.root);
    this.report = report;
  }

  /** The readme is the home page, also when the table of contents leaves it out. */
  addReadme(entries: readonly TocEntry[]): void {
    const { readmePath } = this.space;
    if (!readmePath) return;
    const folder = this.tocFolder();
    const isListed = entries.some(
      (entry) =>
        entry.kind === "item" &&
        entry.target &&
        findTocFile(this.repository, folder, entry.target) === readmePath,
    );
    if (!isListed) this.addPage(readmePath, undefined, undefined, 0);
  }

  add(entry: TocEntry): void {
    if (entry.kind === "group") {
      this.ancestors.length = 0;
      this.groupPath = entry.slug ? `/${entry.slug}` : "";
      this.nodes.push({ heading: entry.title });
      return;
    }
    if (entry.kind === "divider") {
      this.ancestors.length = 0;
      this.groupPath = "";
      if (this.nodes.length > 0) this.nodes.push({ spacer: true });
      return;
    }
    this.ancestors.length = Math.min(this.ancestors.length, entry.level);
    const parentPath = this.ancestors.at(-1)?.path ?? this.groupPath;
    const { target } = entry;
    if (target === undefined) {
      const path = this.uniqueOldPath(
        `${parentPath}/${gitbookSlug(entry.title) || "page"}`,
      );
      this.oldPaths.add(path);
      this.openParents.push(path);
      this.ancestors.push({ path });
      this.nodes.push({ heading: entry.navTitle, depth: entry.level + 1 });
      return;
    }
    const file = findTocFile(this.repository, this.tocFolder(), target);
    if (!file) {
      this.ancestors.push({
        path: `${parentPath}/${gitbookSlug(entry.title)}`,
      });
      this.reportEntryWithoutPage(entry.title, target);
      return;
    }
    const page = this.addPage(
      file,
      entry.title,
      entry.navTitle,
      entry.level,
      parentPath,
    );
    this.ancestors.push({ path: page === "/" ? "" : page });
  }

  private reportEntryWithoutPage(title: string, target: string): void {
    const sourcePath = this.space.summaryPath ?? "";
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(target)) {
      this.externalLinks.push({
        title,
        url: target.startsWith("//") ? `https:${target}` : target,
      });
    } else {
      this.report.brokenLinks.add({
        sourcePath,
        href: null,
        detail: target,
        message: "The table of contents names a page that does not exist.",
      });
    }
  }

  /** Adds a page, and returns the old path that its children start with. */
  private addPage(
    file: string,
    listedTitle: string | undefined,
    navTitle: string | undefined,
    level: number,
    parentPath = "",
  ): string {
    const tocTitle = listedTitle ?? "Introduction";
    const known = this.byFile.get(file);
    if (known) {
      // GitBook gives a file one address. The second entry only holds the entries below it.
      this.nodes.push({ heading: navTitle ?? tocTitle, depth: level + 1 });
      return known.oldPaths[0] === "/"
        ? parentPath
        : `${parentPath}/${this.pathSlug(file, tocTitle)}`;
    }
    const isHome = file === this.space.readmePath;
    // A page read from the live site keeps the URL that the site gave it.
    const liveHref = this.repository.pageHrefs.get(file);
    const oldPath =
      liveHref !== undefined && liveHref.startsWith("/")
        ? liveHref
        : isHome
          ? "/"
          : this.uniqueOldPath(`${parentPath}/${this.pathSlug(file, tocTitle)}`);
    this.oldPaths.add(oldPath);

    const source = readPageSource(this.repository.files.get(file)!);
    // GitBook shows the title of the table of contents, also above a page that starts with another heading.
    const title =
      listedTitle ??
      readString(source.data.title) ??
      source.heading ??
      tocTitle;
    const page = this.createPage(file, source, oldPath, title);
    this.pages.push(page);
    this.byFile.set(file, page);
    // The address of an entry without a page shows a list on GitBook. Here it opens the first page of that list.
    for (const from of this.openParents.splice(0))
      if (oldPath.startsWith(`${from}/`))
        this.moved.push({ from, to: page.href, sourcePath: file });
    if (source.data.hidden !== true) {
      this.nodes.push({
        title: navTitle ?? page.title,
        href: page.href,
        ...(page.icon ? { icon: page.icon } : {}),
        ...(level > 0 ? { depth: level } : {}),
      });
    }
    return oldPath;
  }

  private createPage(
    file: string,
    source: PageSource,
    oldPath: string,
    title: string,
  ): PagePlan {
    const allocated = this.allocator.allocate(oldPath);
    reportPathChange(this.report, file, oldPath, allocated);
    if (allocated.change)
      this.moved.push({ from: oldPath, to: allocated.href, sourcePath: file });
    const description = readString(source.data.description);
    const icon = reportedIcon(
      source.data.icon,
      this.report,
      file,
      allocated.href,
    );
    const layout = isRecord(source.data.layout) ? source.data.layout : {};
    const isHidden = (part: string) =>
      isRecord(layout[part]) && layout[part].visible === false;
    const cover = isHidden("cover") ? undefined : readString(source.data.cover);
    const tags =
      isHidden("tags") || !Array.isArray(source.data.tags)
        ? []
        : source.data.tags.flatMap(
            (tag) => this.tags.get(readString(tag) ?? "") ?? [],
          );
    return {
      sourcePath: file,
      href: allocated.href,
      oldPaths: [oldPath],
      title,
      body: source.body,
      // GitBook can keep the description for search engines only. Doxa shows each one.
      ...(description && !isHidden("description") ? { description } : {}),
      ...(icon ? { icon } : {}),
      ...(cover ? { cover } : {}),
      ...(tags.length > 0 ? { tags } : {}),
    };
  }

  /** The href of a redirect target: a file, a folder, or a URL path. */
  findTarget(target: string): string | undefined {
    if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(target)) return undefined;
    const file = findTocFile(this.repository, this.space.root, target);
    const page = file ? this.byFile.get(file) : undefined;
    if (page) return page.href;
    const path =
      `/${withoutMarkdownExtension(target.replace(/[?#].*$/, "")).replace(/^\.?\/+|\/+$/g, "")}`.toLowerCase();
    return this.pages.find((candidate) =>
      candidate.oldPaths.some((oldPath) => oldPath.toLowerCase() === path),
    )?.href;
  }

  /** The last part of the address: the file name, or the folder name for the page of a folder. */
  private pathSlug(file: string, tocTitle: string): string {
    const name = withoutMarkdownExtension(basename(file));
    const isFolderPage = this.space.summaryPath
      ? /^readme$/i.test(name)
      : /^(?:readme|index)$/i.test(name);
    return (
      gitbookSlug(isFolderPage ? basename(dirname(file)) : name) ||
      gitbookSlug(tocTitle) ||
      "page"
    );
  }

  private uniqueOldPath(path: string): string {
    let unique = path || "/";
    for (let count = 1; this.oldPaths.has(unique); count += 1)
      unique = `${path}-${count}`;
    return unique;
  }

  private tocFolder(): string {
    return this.space.summaryPath
      ? dirname(this.space.summaryPath)
      : this.space.root;
  }
}

/** GitBook makes the table of contents from the folders when `SUMMARY.md` is missing. */
function tocFromFolders(
  repository: Repository,
  space: GitbookSpace,
): TocEntry[] {
  const files = repository
    .filesBelow(space.root)
    .filter(
      (path) =>
        isMarkdownPath(path) &&
        !/(?:^|\/)[._]/.test(path.slice(space.root.length)),
    );
  const entries: TocEntry[] = [];
  const isIndex = (path: string) =>
    /^(?:readme|index)\.mdx?$/i.test(basename(path));
  const titleOf = (path: string) => {
    const { data, heading } = readPageSource(
      repository.files.get(path)!.slice(0, 5_000),
    );
    return (
      readString(data.title) ??
      heading ??
      humanizeSlug(
        withoutMarkdownExtension(
          isIndex(path) ? basename(dirname(path)) : basename(path),
        ),
      )
    );
  };
  const addFile = (path: string, level: number) => {
    const title = titleOf(path);
    entries.push({
      kind: "item",
      level,
      title,
      navTitle: title,
      target: encodeURI(space.root ? path.slice(space.root.length + 1) : path),
    });
  };
  const visit = (folder: string, level: number) => {
    const inside = files.filter((path) => isBelow(path, folder));
    const own = inside.filter((path) => dirname(path) === folder);
    const names = [
      ...new Set(
        inside
          .filter((path) => dirname(path) !== folder)
          .map(
            (path) => path.slice(folder ? folder.length + 1 : 0).split("/")[0]!,
          ),
      ),
    ];
    const indexes = own.filter(isIndex);
    if (folder === space.root) indexes.forEach((path) => addFile(path, level));
    for (const name of [
      ...own.filter((path) => !isIndex(path)),
      ...names,
    ].sort()) {
      if (own.includes(name)) {
        addFile(name, level);
        continue;
      }
      const path = folder ? `${folder}/${name}` : name;
      const index = files.find(
        (file) => dirname(file) === path && isIndex(file),
      );
      if (index) addFile(index, level);
      else
        entries.push({
          kind: "item",
          level,
          title: humanizeSlug(name),
          navTitle: humanizeSlug(name),
        });
      visit(path, level + 1);
    }
  };
  visit(space.root, 0);
  return entries;
}
