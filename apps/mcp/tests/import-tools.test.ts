import type { ProjectScopeClaim } from "@doxahq/contracts/agent-access";
import { docsImportSchema } from "@doxahq/contracts/docs-import";
import { describe, expect, it, vi } from "vitest";
import { waitForImport } from "../src/tools/imports/import-state";
import { docsImport, IMPORT_ID, OTHER, PROJECT_A, PROJECT_B } from "./support/fixtures";
import { createHarness, type HarnessOptions } from "./support/harness";
import { callTool, toolError } from "./support/tool-calls";

const call = async (name: string, args: Record<string, unknown>, options: HarnessOptions = {}) => {
  const harness = createHarness(options);
  const outcome = await callTool(await harness.connect("modern"), name, args);
  return { harness, outcome };
};

const started = (status: "queued" | "ready") => ({
  actions: {
    "project.import": {
      ok: true as const,
      value: { outcome: "completed" as const, result: docsImport(status), policySource: "action_default" as const },
    },
  },
});

describe("import_docs", () => {
  it("waits until the import ends, so one call imports everything", async () => {
    const { harness, outcome } = await call("import_docs", { repository: "acme/docs", name: "Acme" }, started("queued"));

    expect(outcome.isError).toBe(false);
    expect(outcome.structured).toMatchObject({
      outcome: "completed",
      result: { id: IMPORT_ID, status: "ready", siteUrl: "https://acme.doxa.page" },
    });
    expect(harness.actionCalls).toEqual([
      expect.objectContaining({ action: "project.import", projectId: null, payload: { repository: "acme/docs", name: "Acme" } }),
    ]);
  });

  it("shortens the lists of the report and keeps the counts", async () => {
    const { outcome } = await call("import_docs", { repository: "acme/docs" }, started("ready"));
    const { report } = docsImportSchema.parse(outcome.structured["result"]);
    expect(report?.pagesToCheck.count).toBe(30);
    expect(report?.pagesToCheck.items).toHaveLength(20);
  });

  it("shortens the comparison with the live docs and keeps its counts", async () => {
    const { outcome } = await call("import_docs", { repository: "docs.acme.com" }, started("ready"));
    const { comparison } = docsImportSchema.parse(outcome.structured["result"]);
    expect(comparison).toMatchObject({ matched: 20, different: 30 });
    expect(comparison?.pages).toHaveLength(20);
    expect(comparison?.pages[0]).toMatchObject({ differenceCount: 9, differences: { length: 5 } });
  });

  it("says how to continue when the GitHub App is absent", async () => {
    const { outcome } = await call(
      "import_docs",
      { repository: "acme/docs" },
      { actions: { "project.import": { ok: false, error: { code: "repository_app_required", message: "Install the app." } } } },
    );
    expect(toolError(outcome)).toMatchObject({ code: "repository_app_required", hint: expect.stringContaining("import_docs") });
  });

  it("answers after 20 seconds although the import goes on", async () => {
    vi.useFakeTimers();
    try {
      const read = vi.fn(async () => docsImport("queued"));
      const waiting = waitForImport(docsImport("queued"), read);
      await vi.advanceTimersByTimeAsync(20_000);
      await expect(waiting).resolves.toMatchObject({ status: "queued" });
      expect(read).toHaveBeenCalledTimes(20);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("get_import", () => {
  const selected = (projectId: string): ProjectScopeClaim => ({ kind: "selected", projectIds: [projectId] });

  it("returns an import of the user", async () => {
    const { outcome } = await call("get_import", { importId: IMPORT_ID });
    expect(outcome.structured).toMatchObject({ import: { id: IMPORT_ID, status: "ready", projectId: PROJECT_A } });
  });

  it("never returns the import of another person", async () => {
    const { outcome } = await call("get_import", { importId: IMPORT_ID }, { userId: OTHER });
    expect(toolError(outcome).code).toBe("not_found");
  });

  it("keeps to the projects of the connection", async () => {
    const outside = await call("get_import", { importId: IMPORT_ID }, { projectScope: selected(PROJECT_B) });
    expect(toolError(outside.outcome).code).toBe("project_not_in_grant");
    const inside = await call("get_import", { importId: IMPORT_ID }, { projectScope: selected(PROJECT_A) });
    expect(inside.outcome.isError).toBe(false);
  });
});

describe("start_generation on an imported site", () => {
  it("tells the agent to edit the pages instead", async () => {
    const message = "Doxabot does not work on an imported site yet. It would rewrite your pages.";
    const { outcome } = await call(
      "start_generation",
      { projectId: PROJECT_A },
      { actions: { "generation.start": { ok: false, error: { code: "import_not_adopted", message } } } },
    );
    expect(toolError(outcome)).toMatchObject({ code: "import_not_adopted", message, hint: expect.stringContaining("write_page") });
  });
});
