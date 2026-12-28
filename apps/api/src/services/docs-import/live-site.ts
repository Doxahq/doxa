import { normalizeHref, readSiteConfig, sourcePathForHref, type RuntimeNavNode } from "@doxahq/docs-engine";
import type { Env } from "../../env";
import { DocsRepository } from "../../repositories/docs";
import { mapWithConcurrency } from "../../utils/concurrency";
import { EffectiveTree } from "../docs-branches/effective-tree";
import { createR2DocsArtifactReader, createR2DocsContentStore } from "../docs-content/store";
import { DocsImportError } from "./errors";
import type { SiteContent, SitePage } from "./version-files";

const READ_CONCURRENCY = 16;

export interface LiveSite {
  siteId: string;
  slug: string;
  versionId: string;
  artifactPrefix: string;
  content: Omit<SiteContent, "assets">;
  assetHashes: Record<string, string>;
}

/** Reads all content of the published version, the "theirs" side of a sync. */
export async function readLiveSite(env: Env, project: { id: string; name: string }): Promise<LiveSite> {
  const published = await new DocsRepository(env).resolveByProjectId(project.id);
  if (!published) throw new DocsImportError("import_not_ready");
  const { artifactPrefix } = published;
  const files = (await createR2DocsArtifactReader(env.DOCS_BUCKET).readTree(artifactPrefix))?.files ?? {};
  return {
    siteId: published.siteId,
    slug: published.projectSlug,
    versionId: published.publishedVersionId,
    artifactPrefix,
    content: await readVersionContent(env, { artifactPrefix, projectName: project.name }),
    // The storage names each file by its SHA-256, so no image is read.
    assetHashes: Object.fromEntries(
      Object.entries(files).flatMap(([path, { sha256 }]) => (path.startsWith("assets/") ? [[path, sha256]] : [])),
    ),
  };
}

/** Reads the pages, the menu and the settings of one version, also of a preview that nobody published. */
export async function readVersionContent(
  env: Env,
  { artifactPrefix, projectName }: { artifactPrefix: string; projectName: string },
): Promise<LiveSite["content"]> {
  const store = createR2DocsContentStore(env.DOCS_BUCKET);
  const tree = new EffectiveTree(store, artifactPrefix, []);
  const { manifest, navigation } = await tree.content();

  const pages = await mapWithConcurrency(manifest.pages, READ_CONCURRENCY, async (page): Promise<SitePage> => {
    const href = normalizeHref(page.href);
    const content = await tree.read(page.sourcePath || sourcePathForHref(href));
    if (content === null) throw new Error("A page of the live site has no source.");
    return { title: page.title, href, content };
  });
  return {
    pages,
    navigation: {
      sections: navigation.sectionsArtifact as SiteContent["navigation"]["sections"],
      nodesBySection: navigation.documentsBySection as Map<string, RuntimeNavNode[]>,
    },
    siteConfig: await readSiteConfig({ read: (path) => store.readBytes(path) }, { artifactPrefix, manifest, projectName }),
  };
}
