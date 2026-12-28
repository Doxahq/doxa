import { DOCS_IMPORT_LIMITS, type DocsImportReport, type DocsImportReportItem } from "@doxahq/contracts/docs-import";
import { docsAssetUrlPath } from "@doxahq/contracts/docs-assets";
import { normalizeHref, type RuntimeNavNode } from "@doxahq/docs-engine";
import { parseSiteConfigStrict, resolveSiteConfig, SITE_REDIRECT_LIMITS, type ResolvedSiteConfig } from "@doxahq/site-config";
import type { LiveSite } from "./live-site";
import {
  hashJson,
  hashNavigation,
  hashSiteContent,
  isNavigationPath,
  pagePath,
  SITE_CONFIG_PATH,
  type SiteContent,
  type SiteNavigation,
  type SitePage,
  type VersionFile,
} from "./version-files";

export type FileHashes = Readonly<Record<string, string>>;

export interface SyncMerge {
  /** The new version. Null when it would equal the live one. */
  content: SiteContent | null;
  /** Images of the live version that the new version keeps. */
  keptAssetPaths: string[];
  /** All pages after the sync, for the URL check. */
  pages: SitePage[];
  siteConfig: ResolvedSiteConfig;
  keptPages: DocsImportReport["pagesToCheck"];
  changes: NonNullable<DocsImportReport["changes"]>;
  /** The base of the next sync. */
  fileHashes: Record<string, string>;
}

/**
 * Merges a new conversion into the live site, file by file. `base` holds the
 * hashes of the last import:
 *
 * - a live file that equals its base follows the repository;
 * - a live file that a person edited or deleted in Doxa stays as it is;
 * - a file that only Doxa has stays.
 *
 * The next base is always the new conversion, also for a kept file, so a kept
 * file still counts as edited the next time. A navigation that follows the
 * repository is the exception: its base is the merged navigation, because the
 * merge can add kept pages to it.
 */
export async function mergeSync(base: FileHashes, live: LiveSite, next: SiteContent): Promise<SyncMerge> {
  const [liveSettings, nextHashes] = await Promise.all([hashSiteContent(live.content), hashSiteContent(next)]);
  const liveHashes: Record<string, string> = { ...liveSettings, ...live.assetHashes };
  const decide = (path: string) => decideFile(base[path], liveHashes[path], nextHashes[path]);

  const kept: DocsImportReportItem[] = [];
  const changes = { added: 0, updated: 0, removed: 0 };
  const nextPages = new Map(next.pages.map((page) => [page.href, page]));
  const livePages = new Map(live.content.pages.map((page) => [page.href, page]));
  const removed = new Set<string>();
  const added: SitePage[] = [];
  const pages: SitePage[] = [];

  // The live order first, so an unchanged site keeps the order of its files.
  for (const page of live.content.pages) {
    const path = pagePath(page.href);
    const decision = decide(path);
    const update = nextPages.get(page.href);
    if (decision === "take" && update) {
      if (liveHashes[path] !== nextHashes[path]) changes.updated += 1;
      pages.push(update);
    } else if (decision === "remove") {
      changes.removed += 1;
      removed.add(page.href);
    } else {
      pages.push(page);
      // A page that was never in the repository is no news for the team.
      if (base[path] !== undefined || update) {
        kept.push(keptPage(page.href, "This page was edited in Doxa, so the sync kept it."));
      }
    }
  }
  for (const page of next.pages) {
    if (livePages.has(page.href)) continue;
    if (decide(pagePath(page.href)) === "take") {
      changes.added += 1;
      added.push(page);
      pages.push(page);
    } else {
      // No link: the site does not have this page.
      kept.push({ ...keptPage(page.href, "This page was deleted in Doxa, so the sync did not add it again."), href: null });
    }
  }

  const hrefs = new Set(pages.map(({ href }) => href));
  const navigationIsEdited = [...new Set([...Object.keys(base), ...Object.keys(liveHashes)])]
    .filter(isNavigationPath)
    .some((path) => base[path] !== liveHashes[path]);
  // The edited side names the page: a kept page in the new navigation, a
  // page with a new title in the kept navigation.
  const navigation = navigationIsEdited
    ? withPages(live.content.navigation, {
        hrefs,
        extra: added,
        titles: titlesOf(pages.filter(({ href, title }) => nextPages.get(href)?.title === title && livePages.get(href)?.title !== title)),
      })
    : withPages(next.navigation, {
        hrefs,
        extra: keptOutside(next.navigation, live.content.navigation, pages),
        titles: titlesOf(pages.filter((page) => livePages.get(page.href) === page && nextPages.get(page.href)?.title !== page.title)),
      });
  const siteConfig =
    decide(SITE_CONFIG_PATH) === "keep" ? withNewRedirects(live.content.siteConfig, next.siteConfig) : next.siteConfig;

  const assets = mergeAssets({ base, live, next, nextHashes, pages, decide });
  const hasChanges =
    changes.added + changes.updated + changes.removed + assets.write.length + assets.removedCount > 0 ||
    (await hashJson(siteConfig)) !== liveHashes[SITE_CONFIG_PATH] ||
    (await exactNavigationHash(navigation)) !== (await exactNavigationHash(live.content.navigation));

  return {
    content: hasChanges ? { pages, navigation, siteConfig, assets: assets.write } : null,
    keptAssetPaths: assets.keptPaths,
    pages,
    siteConfig,
    keptPages: { count: kept.length, items: kept.slice(0, DOCS_IMPORT_LIMITS.maxReportItems) },
    changes,
    fileHashes: navigationIsEdited
      ? nextHashes
      : { ...withoutNavigation(nextHashes), ...Object.fromEntries(await hashNavigation(navigation)) },
  };
}

function withoutNavigation(hashes: FileHashes): Record<string, string> {
  return Object.fromEntries(Object.entries(hashes).filter(([path]) => !isNavigationPath(path)));
}

function titlesOf(pages: readonly SitePage[]): ReadonlyMap<string, string> {
  return new Map(pages.map(({ href, title }) => [href, title]));
}

/** `keep` also covers "stay deleted" for a file that the live version does not have. */
function decideFile(base: string | undefined, live: string | undefined, next: string | undefined): "take" | "keep" | "remove" {
  if (live === next) return "take";
  if (live !== base) return "keep";
  return next === undefined ? "remove" : "take";
}

function keptPage(href: string, message: string): DocsImportReportItem {
  return { sourcePath: "", href, detail: href, message };
}

/** Kept pages that the new navigation does not list, but that a reader could find before. */
function keptOutside(next: SiteNavigation, live: SiteNavigation, pages: readonly SitePage[]): SitePage[] {
  const listed = listedHrefs(next);
  const wasListed = listedHrefs(live);
  return pages.filter(({ href }) => wasListed.has(href) && !listed.has(href));
}

function listedHrefs(navigation: SiteNavigation): Set<string> {
  return new Set(
    [...navigation.nodesBySection.values()].flatMap((nodes) =>
      nodes.flatMap((node) => ("href" in node ? [normalizeHref(node.href)] : [])),
    ),
  );
}

/** Drops links to missing pages, sets the given titles, and adds `extra` at the end of the default section. */
function withPages(
  navigation: SiteNavigation,
  { hrefs, extra, titles }: { hrefs: ReadonlySet<string>; extra: readonly SitePage[]; titles: ReadonlyMap<string, string> },
): SiteNavigation {
  const nodesBySection = new Map(
    [...navigation.nodesBySection].map(([slug, nodes]): [string, RuntimeNavNode[]] => [
      slug,
      nodes
        .filter((node) => !("href" in node) || hrefs.has(normalizeHref(node.href)))
        .map((node) => ("href" in node ? { ...node, title: titles.get(normalizeHref(node.href)) ?? node.title } : node)),
    ]),
  );
  const defaultSlug = nodesBySection.has("default") ? "default" : [...nodesBySection.keys()][0];
  if (defaultSlug !== undefined && extra.length > 0) {
    nodesBySection.set(defaultSlug, [
      ...(nodesBySection.get(defaultSlug) ?? []),
      ...extra.map(({ title, href }) => ({ title, href })),
    ]);
  }
  return { sections: navigation.sections, nodesBySection };
}

/** The team's settings, plus redirects for old paths that they do not name. */
function withNewRedirects(live: ResolvedSiteConfig, next: ResolvedSiteConfig): ResolvedSiteConfig {
  const known = new Set(live.redirects?.map(({ from }) => from));
  const added = (next.redirects ?? []).filter(({ from }) => !known.has(from));
  if (added.length === 0) return live;
  const merged = parseSiteConfigStrict({
    ...live,
    redirects: [...(live.redirects ?? []), ...added].slice(0, SITE_REDIRECT_LIMITS.entries),
  });
  // Together they can form a loop. The team's own list wins then.
  return merged.ok ? resolveSiteConfig(merged.config) : live;
}

function mergeAssets(input: {
  base: FileHashes;
  live: LiveSite;
  next: SiteContent;
  nextHashes: FileHashes;
  pages: readonly SitePage[];
  decide: (path: string) => "take" | "keep" | "remove";
}): { write: VersionFile[]; keptPaths: string[]; removedCount: number } {
  const { live, next, nextHashes, pages, decide } = input;
  const write = next.assets.filter(({ path }) => decide(path) === "take" && live.assetHashes[path] !== nextHashes[path]);
  const written = new Set(write.map(({ path }) => path));
  const keptPaths = Object.keys(live.assetHashes).filter((path) => {
    if (written.has(path)) return false;
    // A page that the team kept can still show an image that the repository lost.
    return decide(path) !== "remove" || pages.some(({ content }) => content.includes(docsAssetUrlPath(fileName(path))));
  });
  return { write, keptPaths, removedCount: Object.keys(live.assetHashes).length - keptPaths.length - [...written].filter((path) => path in live.assetHashes).length };
}

function fileName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** Unlike the stored hashes, this one sees a new title. */
function exactNavigationHash(navigation: SiteNavigation): Promise<string> {
  return hashJson({ sections: navigation.sections, nodes: Object.fromEntries(navigation.nodesBySection) });
}
