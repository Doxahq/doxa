import { PlanLimitError } from "@doxahq/billing";
import type { DocsImportDto } from "@doxahq/contracts/docs-import";
import { describe, expect, it, vi } from "vitest";
import { projectImportAction } from "../../../src/services/agent-actions/actions/project-import";
import { describeKnownActionError } from "../../../src/services/agent-actions/action-error-codes";
import { DocsImportError } from "../../../src/services/docs-import/errors";

const STARTED: DocsImportDto = {
  id: "77777777-7777-4777-8777-777777777777",
  kind: "project",
  status: "queued",
  sourceKind: "repository",
  repository: "acme/docs",
  ref: null,
  path: null,
  commit: null,
  projectId: "11111111-1111-4111-8111-111111111111",
  siteUrl: null,
  sourceSiteUrl: null,
  comparison: null,
  report: null,
  urlCheck: null,
  error: null,
  createdAt: "2026-12-24T10:00:00.000Z",
  finishedAt: null,
  expiresAt: null,
};
const TEAM_ID = "22222222-2222-4222-8222-222222222222";

function run(importDocs: () => Promise<unknown>) {
  return projectImportAction.restore({ payload: { repository: "acme/docs", name: "Acme" }, snapshot: {} })!.execute({
    target: { kind: "principal", userId: "user-1" as never },
    services: { projects: { importDocs } } as never,
    requester: {} as never,
    decision: {} as never,
  });
}

describe("project.import", () => {
  it("takes a repository link and refuses a team or another host", () => {
    const accepts = (payload: unknown) => projectImportAction.payloadSchema.safeParse(payload).success;
    expect(accepts({ repository: "https://github.com/acme/docs/tree/main/docs" })).toBe(true);
    expect(accepts({ repository: "acme/docs", teamId: TEAM_ID })).toBe(false);
    expect(accepts({ repository: "https://gitlab.com/acme/docs" })).toBe(false);
  });

  it("imports for the user of the connection", async () => {
    const importDocs = vi.fn(async () => STARTED);
    await expect(run(importDocs)).resolves.toEqual(STARTED);
    expect(importDocs).toHaveBeenCalledWith({ userId: "user-1", link: "acme/docs", name: "Acme" });
  });

  it("gives the agent the plan limit and the import problem", async () => {
    const limit = new PlanLimitError({ key: "account.projects", limit: 1, used: 1, accountId: "acct_1", plan: "free" });
    await expect(run(() => Promise.reject(limit))).rejects.toMatchObject({ code: "plan_limit" });
    const app = new DocsImportError("repository_app_required");
    await expect(run(() => Promise.reject(app))).rejects.toBe(app);
    expect(describeKnownActionError(app)).toEqual({ code: "repository_app_required", message: app.message });
  });
});
