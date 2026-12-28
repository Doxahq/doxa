import type { DocsImportSoonTool } from "@doxahq/contracts/docs-import";
import { createDb, schema, type DbEnv } from "@doxahq/db";

/** "Tell me when it is ready" for a docs tool that Doxa does not import yet. */
export class DocsImportToolRequestsRepository {
  private readonly db;

  constructor(env: DbEnv) {
    this.db = createDb(env);
  }

  /** One row per person and tool, so a second click changes nothing. */
  async record(input: { userId: string; tool: DocsImportSoonTool }): Promise<void> {
    await this.db.insert(schema.docsImportToolRequests).values(input).onConflictDoNothing();
  }
}
