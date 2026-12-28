import { relativeNavigationPathForSection } from "@doxahq/contracts/docs-branches";
import { canonicalJson, type JsonValue } from "@doxahq/contracts/docs-prerender";
import { createRuntimeDocsArtifacts, sha256Hex, sourcePathForHref, type RuntimeNavNode } from "@doxahq/docs-engine";
import type { ResolvedSiteConfig } from "@doxahq/site-config";
import type { WrittenVersion } from "../../repositories/docs";
import type { DocsImportTarget } from "../../repositories/docs-imports";
import { DocsVersionGcEntriesRepository } from "../../repositories/docs-version-gc-entries";
import type { Env } from "../../env";
import { mapWithConcurrency } from "../../utils/concurrency";
import { planSeamsFromEnv } from "../billing/plan-seams";
import { toJsonArtifact } from "../docs-content/artifacts";
import { createR2DocsContentStore } from "../docs-content/store";

const WRITE_CONCURRENCY = 8;
const SECTIONS_PATH = "settings/sections.json";
const SITE_CONFIG_PATH = "settings/site.json";

/** One file of a version, by its path inside the version. */
export interface VersionFile {
  path: string;
  content: string | Uint8Array;
  contentType: string;
}

export interface SitePage {
  title: string;
  href: string;
  content: string;
}

/** The navigation as stored: `settings/sections.json` and one node list for each section. */
export interface SiteNavigation {
  sections: { slug: string; label: string; [key: string]: unknown }[];
  nodesBySection: Map<string, RuntimeNavNode[]>;
}

/** All content of one site version that an import owns or a person can edit. */
export interface SiteContent {
  pages: SitePage[];
  navigation: SiteNavigation;
  siteConfig: ResolvedSiteConfig;
  assets: VersionFile[];
}

/**
 * Writes a complete version folder. The version is not visible yet. A folder
 * whose version row never arrives is collected after a day.
 */
export async function writeImportVersion(
  env: Env,
  target: DocsImportTarget,
  content: SiteContent,
  /** Unchanged files of the live version, by path. */
  reuse: { basePrefix: string; paths: readonly string[] } | null,
): Promise<WrittenVersion> {
  const versionId = crypto.randomUUID();
  const { navigation } = content;
  const bundle = await createRuntimeDocsArtifacts({
    siteId: target.siteId,
    versionId,
    projectSlug: target.slug,
    projectName: target.name,
    entitlements: await planSeamsFromEnv(env).entitlements.getProjectEntitlements(target.projectId),
    siteConfig: content.siteConfig,
    pages: content.pages.map(({ title, href, content: source }) => ({ title, route: href, content: source })),
    navigationTree: {
      sections: navigation.sections.map(({ slug, label }) => ({
        slug,
        label,
        nodes: navigation.nodesBySection.get(slug) ?? [],
      })),
    },
  });
  // A live section can hold fields that the navigation tree does not carry.
  const files: VersionFile[] = bundle.files.map((file) =>
    file.path === SECTIONS_PATH ? { ...file, content: toJsonArtifact(navigation.sections) } : file,
  );

  await new DocsVersionGcEntriesRepository(env).enqueueOrphanVersionPrefix({ siteId: target.siteId, versionId });
  const writer = await createR2DocsContentStore(env.DOCS_BUCKET).openVersion({
    siteId: target.siteId,
    versionId,
    basePrefix: reuse?.basePrefix ?? null,
  });
  await mapWithConcurrency([...files, ...content.assets], WRITE_CONCURRENCY, (file) =>
    writer.put(file.path, file.content, file.contentType),
  );
  await mapWithConcurrency(reuse?.paths ?? [], WRITE_CONCURRENCY, (path) => writer.copy(path));
  return { siteId: target.siteId, versionId, ...(await writer.commit()) };
}

export function pagePath(href: string): string {
  return sourcePathForHref(href);
}

export async function hashContent(content: string | Uint8Array): Promise<string> {
  return sha256Hex(typeof content === "string" ? new TextEncoder().encode(content) : content);
}

/**
 * Hashes by path: one entry for each page, image and settings file. Settings
 * are hashed by value, because the editor writes the same JSON in its own
 * format. A navigation hash leaves out page titles, because they follow the
 * pages: a new page title is an edit of the page and not of the navigation.
 */
export async function hashSiteContent(content: Omit<SiteContent, "assets"> & Partial<Pick<SiteContent, "assets">>): Promise<Record<string, string>> {
  const entries = await Promise.all([
    ...content.pages.map(async (page) => [pagePath(page.href), await hashContent(page.content)] as const),
    ...(content.assets ?? []).map(async (asset) => [asset.path, await hashContent(asset.content)] as const),
    ...(await hashNavigation(content.navigation)),
    hashJson(content.siteConfig).then((hash) => [SITE_CONFIG_PATH, hash] as const),
  ]);
  return Object.fromEntries(entries);
}

export async function hashNavigation(navigation: SiteNavigation): Promise<[path: string, hash: string][]> {
  return Promise.all([
    hashJson(navigation.sections).then((hash): [string, string] => [SECTIONS_PATH, hash]),
    ...[...navigation.nodesBySection].map(async ([slug, nodes]): Promise<[string, string]> => [
      relativeNavigationPathForSection(slug),
      await hashJson(nodes.map((node) => ("href" in node ? { ...node, title: "" } : node))),
    ]),
  ]);
}

export function hashJson(value: unknown): Promise<string> {
  // Parsed again, so an undefined field and a missing one are the same.
  return hashContent(canonicalJson(JSON.parse(JSON.stringify(value)) as JsonValue));
}

export function isNavigationPath(path: string): boolean {
  return path === SECTIONS_PATH || path.startsWith("settings/documents");
}

export { SITE_CONFIG_PATH };
