import { describe, expect, test } from "vitest";
import type { Env } from "../../../src/env";
import type { DocsImportRow } from "../../../src/repositories/docs-imports";
import {
  captureImportClaimed,
  captureImportFinished,
  captureImportStarted,
  captureUrlCheckFinished,
} from "../../../src/services/docs-import/import-analytics";
import { recordingProductAnalytics } from "../../support/recording-product-analytics";

const PROJECT = "11111111-1111-4111-8111-111111111111";
const createdAt = new Date("2026-12-24T10:00:00.000Z");
const now = new Date("2026-12-24T10:00:12.400Z");

const row = (overrides: Partial<DocsImportRow> = {}) =>
  ({
    kind: "project",
    userId: "user-1",
    projectId: PROJECT,
    entryPoint: "dashboard",
    sourceRepository: "secret-org/secret-docs",
    sourcePath: "secret-folder",
    sourceTool: null,
    createdAt,
    ...overrides,
  }) as DocsImportRow;

function setup() {
  const analytics = recordingProductAnalytics();
  return { analytics, env: { PRODUCT_ANALYTICS: analytics.binding } as unknown as Env };
}

describe("import events", () => {
  test("a signed-in import records its result in groups, and no name of the repository", async () => {
    const { analytics, env } = setup();
    captureImportStarted(env, row({ entryPoint: "mcp" }));
    captureImportFinished(env, row(), { projectId: PROJECT, tool: "gitbook", pageCount: 37, now });
    captureUrlCheckFinished(env, {
      userId: "user-1",
      projectId: PROJECT,
      urlCheck: { checkedAt: now.toISOString(), total: 40, missingCount: 3, results: [{ from: "/secret-page", result: "missing", to: null }] },
    });

    const events = await analytics.events();
    expect(events.map(({ event }) => event)).toEqual(["import_started", "import_finished", "import_url_check_finished"]);
    expect(events[0]?.properties).toMatchObject({ kind: "project", via: "mcp" });
    expect(events[1]?.properties).toMatchObject({ result: "ready", tool: "gitbook", page_count_band: "11-50", duration_s: 12 });
    expect(events[2]?.properties).toMatchObject({ missing_count_band: "1-10" });
    expect(JSON.stringify(events)).not.toContain("secret");
  });

  test("a failed import records the code", async () => {
    const { analytics, env } = setup();
    captureImportFinished(env, row(), { projectId: null, errorCode: "docs_not_found", now });
    expect((await analytics.events())[0]?.properties).toMatchObject({ result: "failed", error_code: "docs_not_found" });
  });

  test("a preview has no Doxa user, so it records nothing until the claim", async () => {
    const { analytics, env } = setup();
    const preview = row({ kind: "preview", userId: null, entryPoint: "migrate_gitbook", sourceTool: "gitbook" });
    captureImportStarted(env, preview);
    captureImportFinished(env, preview, { projectId: PROJECT, tool: "gitbook", pageCount: 3, now });
    expect(await analytics.events()).toEqual([]);

    captureImportClaimed(env, { userId: "user-1", projectId: PROJECT, row: preview });
    const events = await analytics.events();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ event: "import_claimed", properties: { tool: "gitbook", entry_point: "migrate_gitbook" } });
  });
});
