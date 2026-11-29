import type { DocsChatSite } from "@doxahq/docs-chat";
import { manifestPathForPrefix, normalizeHref, parseDocsManifestText, readSiteConfig } from "@doxahq/docs-engine";

import type { DocsChatLiveSite, DocsChatRepository } from "../../repositories/docs-chat";
import type { DocsContentStore } from "../docs-content/store";

/** One page of the live version: where its source is, and its title. */
export interface DocsChatPageEntry {
  title: string;
  sourcePath: string;
}

/** Everything the chat needs about one site's live version. */
export interface DocsChatSiteContext {
  live: DocsChatLiveSite;
  /** True when the published settings turn chat on. */
  chatOn: boolean;
  site: DocsChatSite;
  /** Page path → its entry, from the manifest. */
  pages: ReadonlyMap<string, DocsChatPageEntry>;
}

type VersionData = Omit<DocsChatSiteContext, "live">;

export interface DocsChatSiteLoaderDeps {
  sites: Pick<DocsChatRepository, "findLiveSite">;
  store: Pick<DocsContentStore, "read" | "readBytes">;
  /** Versions kept in memory. A version never changes, so its data never goes stale. */
  cacheSize?: number;
}

/**
 * Loads a site's live version for the chat. The database row is read on every
 * request, so a publish takes effect at once; the version's manifest and
 * settings are read once per version and kept in memory.
 */
export class DocsChatSiteLoader {
  private readonly versions = new Map<string, Promise<VersionData | null>>();
  private readonly cacheSize: number;

  constructor(private readonly deps: DocsChatSiteLoaderDeps) {
    this.cacheSize = deps.cacheSize ?? 200;
  }

  /** Null when the site has no live version or its version cannot be read. */
  async load(siteId: string): Promise<DocsChatSiteContext | null> {
    const live = await this.deps.sites.findLiveSite(siteId);
    if (!live) return null;
    const data = await this.versionData(live);
    return data ? { live, ...data } : null;
  }

  private versionData(live: DocsChatLiveSite): Promise<VersionData | null> {
    const cached = this.versions.get(live.versionId);
    if (cached) {
      // Refresh its place: the map keeps insertion order, so the oldest goes first.
      this.versions.delete(live.versionId);
      this.versions.set(live.versionId, cached);
      return cached;
    }
    const loading = readVersionData(this.deps.store, live).catch(() => null);
    this.versions.set(live.versionId, loading);
    // A failed read is not kept, so the next request tries again.
    void loading.then((data) => {
      if (!data) this.versions.delete(live.versionId);
    });
    while (this.versions.size > this.cacheSize) {
      const oldest = this.versions.keys().next().value;
      if (oldest === undefined) break;
      this.versions.delete(oldest);
    }
    return loading;
  }
}

async function readVersionData(
  store: DocsChatSiteLoaderDeps["store"],
  live: DocsChatLiveSite,
): Promise<VersionData | null> {
  const raw = await store.read(manifestPathForPrefix(live.artifactPrefix));
  const parsed = raw ? parseDocsManifestText(raw) : null;
  if (!parsed?.ok) return null;
  const manifest = parsed.manifest;

  // The one site-config reader: integrity check, size limit, lenient parse.
  const config = await readSiteConfig(
    { read: (key) => store.readBytes(key) },
    { artifactPrefix: live.artifactPrefix, projectName: live.projectName, manifest },
  );
  const ai = config.features.ai;

  const pages = new Map<string, DocsChatPageEntry>(
    manifest.pages.map((page) => [normalizeHref(page.href), { title: page.title, sourcePath: page.sourcePath }]),
  );
  return {
    chatOn: ai.chat,
    pages,
    site: {
      name: config.name,
      pages: [...pages].map(([href, page]) => ({ href, title: page.title })),
      ...(ai.instructions ? { instructions: ai.instructions } : {}),
      ...(ai.rules ? { rules: ai.rules } : {}),
      ...(ai.assistant?.support ? { support: ai.assistant.support } : {}),
    },
  };
}
