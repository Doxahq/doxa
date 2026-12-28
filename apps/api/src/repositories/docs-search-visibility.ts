import { createDb, schema } from "@doxahq/db";
import { and, eq, ne, sql } from "drizzle-orm";
import { withDocsCacheInvalidation, type DocsCacheDeliveryEnv } from "./docs-cache-mutation";

const sites = schema.docsSites;

export interface SearchEngineVisibility {
  projectSlug: string;
  hidden: boolean;
}

/**
 * Whether search engines may index a site's `<slug>.doxa.page` hostname.
 * Callers authorize the project first: these methods check no user.
 */
export class DocsSearchVisibilityRepository {
  private readonly db;

  constructor(private readonly env: DocsCacheDeliveryEnv) {
    this.db = createDb(env);
  }

  async getSearchEngineVisibility(projectId: string): Promise<SearchEngineVisibility | null> {
    const [site] = await this.db
      .select({ projectSlug: sites.slug, hidden: sites.hiddenFromSearchEngines })
      .from(sites)
      .where(eq(sites.projectId, projectId))
      .limit(1);
    return site ?? null;
  }

  /**
   * The dispatcher reads the setting from the hostname map, so a change commits
   * together with the invalidation that rewrites the site's map entries.
   */
  async setSearchEngineVisibility(projectId: string, hidden: boolean): Promise<void> {
    await withDocsCacheInvalidation(this.db, this.env, async (tx, enqueue) => {
      const [changed] = await tx
        .update(sites)
        .set({ hiddenFromSearchEngines: hidden, updatedAt: sql`now()` })
        .where(and(eq(sites.projectId, projectId), ne(sites.hiddenFromSearchEngines, hidden)))
        .returning({ siteId: sites.id });
      if (changed) await enqueue({ siteId: changed.siteId });
    });
  }
}
