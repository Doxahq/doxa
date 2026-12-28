import { beforeEach, describe, expect, test, vi } from "vitest";
import type { TeamRole } from "@doxahq/contracts/teams";
import { createApiRouter } from "../../src/http/app";

const OWNER = "owner-1";
const MEMBER = "member-1";
const TEAM = "55555555-5555-4555-8555-555555555555";
const PROJECT = "11111111-1111-4111-8111-111111111111";

const mocks = vi.hoisted(() => ({
  userId: "member-1",
  access: null as null | import("../support/in-memory-project-access").InMemoryProjectAccess,
  site: { projectSlug: "acme", hidden: false } as { projectSlug: string; hidden: boolean } | null,
  set: vi.fn(),
}));

vi.mock("../../src/http/auth", () => ({
  withUser: (_context: unknown, handler: (userId: string) => Promise<Response>) => handler(mocks.userId),
}));
vi.mock("../../src/services/agent-access/project-access-repository", () => ({
  ProjectAccessRepository: vi.fn(() => mocks.access),
}));
vi.mock("../../src/repositories/docs-search-visibility", () => ({
  DocsSearchVisibilityRepository: vi.fn(() => ({
    getSearchEngineVisibility: async () => mocks.site,
    setSearchEngineVisibility: mocks.set,
  })),
}));

const { InMemoryProjectAccess } = await import("../support/in-memory-project-access");
const { createDocsSearchVisibilityRoutes } = await import("../../src/routes/docs-search-visibility");

function as(role: TeamRole | null) {
  mocks.access = new InMemoryProjectAccess(
    { [PROJECT]: { owner: OWNER, teamId: TEAM } },
    { [TEAM]: role ? { [MEMBER]: role } : {} },
  );
}

function request(body?: unknown) {
  const app = createApiRouter();
  app.route("/projects/:projectId/search-visibility", createDocsSearchVisibilityRoutes());
  return app.request(
    `http://localhost/projects/${PROJECT}/search-visibility`,
    body === undefined ? {} : { method: "PUT", body: JSON.stringify(body) },
    { DOCS_BASE_DOMAIN: "doxa.page" },
  );
}

beforeEach(() => {
  mocks.site = { projectSlug: "acme", hidden: false };
  mocks.set.mockReset();
  mocks.set.mockImplementation(async (_projectId: string, hidden: boolean) => {
    if (mocks.site) mocks.site = { ...mocks.site, hidden };
  });
});

describe("/projects/:projectId/search-visibility", () => {
  test("a viewer reads the setting and cannot change it", async () => {
    as("viewer");

    const read = await request();
    expect(read.status).toBe(200);
    await expect(read.json()).resolves.toEqual({ hostname: "acme.doxa.page", hiddenFromSearchEngines: false });
    expect((await request({ hiddenFromSearchEngines: true })).status).toBe(403);
    expect(mocks.set).not.toHaveBeenCalled();
  });

  test("an editor changes it", async () => {
    as("editor");
    const response = await request({ hiddenFromSearchEngines: true });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ hostname: "acme.doxa.page", hiddenFromSearchEngines: true });
    expect(mocks.set).toHaveBeenCalledWith(PROJECT, true);
  });

  test.each([{}, { hiddenFromSearchEngines: "yes" }, { hiddenFromSearchEngines: true, projectId: "other" }])(
    "refuses the body %j",
    async (body) => {
      as("editor");
      expect((await request(body)).status).toBe(400);
      expect(mocks.set).not.toHaveBeenCalled();
    },
  );

  test("answers 404 to a stranger and for a project without a site", async () => {
    as(null);
    expect((await request()).status).toBe(404);

    as("viewer");
    mocks.site = null;
    expect((await request()).status).toBe(404);
  });
});
