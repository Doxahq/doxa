import { PlanLimitError } from "@doxahq/billing";
import type { DocsImportDto, DocsImportErrorCode } from "@doxahq/contracts/docs-import";
import type { TeamRole } from "@doxahq/contracts/teams";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { createApiRouter } from "../../src/http/app";

const OWNER = "owner-1";
const MEMBER = "member-1";
const TEAM = "55555555-5555-4555-8555-555555555555";
const PROJECT = "11111111-1111-4111-8111-111111111111";
const IMPORT = "77777777-7777-4777-8777-777777777777";

const mocks = vi.hoisted(() => ({
  userId: "member-1" as string | null,
  access: null as null | import("../support/in-memory-project-access").InMemoryProjectAccess,
  authorizeTeam: vi.fn(),
  findOwnImport: vi.fn(),
  projects: { start: vi.fn(), read: vi.fn(), sync: vi.fn(), checkUrls: vi.fn(), acceptMissingUrls: vi.fn(), compareWithSite: vi.fn() },
  previews: { start: vi.fn(), read: vi.fn(), claim: vi.fn(), lookup: vi.fn() },
  toolRequests: { record: vi.fn() },
  adoption: { adopt: vi.fn(), setChangeScope: vi.fn() },
}));

vi.mock("../../src/http/auth", () => ({
  withUser: (_context: unknown, handler: (userId: string) => Promise<Response>) =>
    mocks.userId ? handler(mocks.userId) : Promise.resolve(new Response(null, { status: 401 })),
}));
vi.mock("../../src/services/agent-access/project-access-repository", () => ({
  ProjectAccessRepository: vi.fn(() => mocks.access),
}));
vi.mock("../../src/routes/teams", () => ({ authorizeNewProjectTeam: mocks.authorizeTeam }));
vi.mock("../../src/services/docs-import/project-imports", () => ({ ProjectImportsService: vi.fn(() => mocks.projects) }));
vi.mock("../../src/services/docs-import/import-previews", () => ({ ImportPreviewsService: vi.fn(() => mocks.previews) }));
vi.mock("../../src/services/docs-import/import-reader", () => ({ findOwnImport: mocks.findOwnImport }));
vi.mock("../../src/services/docs-import/import-adoption", () => ({ ImportAdoptionService: { fromEnv: vi.fn(() => mocks.adoption) } }));
vi.mock("../../src/repositories/docs-import-tool-requests", () => ({ DocsImportToolRequestsRepository: vi.fn(() => mocks.toolRequests) }));

const { InMemoryProjectAccess } = await import("../support/in-memory-project-access");
const { DocsImportError } = await import("../../src/services/docs-import/errors");
const { createImportPreviewRoutes, createImportProjectRoutes, createProjectImportRoutes } = await import(
  "../../src/routes/docs-imports"
);

const dto = { id: IMPORT, status: "queued" } as DocsImportDto;

function as(role: TeamRole | null) {
  mocks.access = new InMemoryProjectAccess(
    { [PROJECT]: { owner: OWNER, teamId: TEAM } },
    { [TEAM]: role ? { [MEMBER]: role } : {} },
  );
}

function request(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) {
  const app = createApiRouter();
  app.route("/projects/import", createImportProjectRoutes());
  app.route("/projects/:projectId/import", createProjectImportRoutes());
  app.route("/imports", createImportPreviewRoutes());
  const { body, ...rest } = init;
  return app.request(`http://localhost${path}`, { ...rest, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, {});
}

const post = (path: string, body?: unknown, headers?: Record<string, string>) =>
  request(path, { method: "POST", body, ...(headers ? { headers } : {}) });

beforeEach(() => {
  mocks.userId = MEMBER;
  mocks.findOwnImport.mockReset();
  for (const method of [...Object.values(mocks.projects), ...Object.values(mocks.previews), ...Object.values(mocks.adoption), mocks.toolRequests.record]) {
    method.mockReset();
  }
  mocks.authorizeTeam.mockReset().mockResolvedValue({ ok: true, team: null });
});

describe("POST /projects/import", () => {
  test("starts the import for the person and the team that the check gave", async () => {
    const team = { id: TEAM };
    mocks.authorizeTeam.mockResolvedValue({ ok: true, team });
    mocks.projects.start.mockResolvedValue(dto);
    const response = await post("/projects/import", { repository: "acme/docs", name: "Acme", teamId: TEAM });

    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toEqual({ import: dto });
    expect(mocks.projects.start).toHaveBeenCalledWith({
      userId: MEMBER,
      team,
      link: "acme/docs",
      name: "Acme",
      entryPoint: "dashboard",
    });
  });

  test("passes the ownership tick of a site import, and refuses anything but true", async () => {
    mocks.projects.start.mockResolvedValue(dto);
    expect((await post("/projects/import", { repository: "docs.acme.com", confirmOwnership: true })).status).toBe(202);
    expect(mocks.projects.start).toHaveBeenCalledWith(expect.objectContaining({ link: "docs.acme.com", confirmOwnership: true }));
    expect((await post("/projects/import", { repository: "docs.acme.com", confirmOwnership: false })).status).toBe(400);
    expect(mocks.projects.start).toHaveBeenCalledTimes(1);
  });

  test("a person without the right in the team starts nothing", async () => {
    mocks.authorizeTeam.mockResolvedValue({ ok: false, response: new Response(null, { status: 403 }) });
    expect((await post("/projects/import", { repository: "acme/docs", teamId: TEAM })).status).toBe(403);
    expect(mocks.projects.start).not.toHaveBeenCalled();
  });

  test.each([{}, { repository: "https://gitlab.com/acme/docs" }, { repository: "acme/docs", userId: OWNER }])(
    "refuses the body %j",
    async (body) => {
      expect((await post("/projects/import", body)).status).toBe(400);
      expect(mocks.projects.start).not.toHaveBeenCalled();
    },
  );

  test("needs a session", async () => {
    mocks.userId = null;
    expect((await post("/projects/import", { repository: "acme/docs" })).status).toBe(401);
  });

  test("the plan limit keeps the answer that opens the billing dialog", async () => {
    mocks.projects.start.mockRejectedValue(new PlanLimitError({ key: "account.projects", limit: 1, used: 1 }));
    const response = await post("/projects/import", { repository: "acme/docs" });
    expect(response.status).toBe(403);
    expect(JSON.stringify(await response.json())).toContain("plan_limit");
  });

  test.each<[DocsImportErrorCode, number]>([
    ["repository_app_required", 409],
    ["repository_not_found", 404],
    ["github_rate_limited", 503],
    ["docs_site_unreadable", 422],
    ["docs_site_blocked", 422],
    ["ownership_not_confirmed", 422],
    ["site_too_large", 422],
    ["repository_unknown", 422],
  ])("%s answers %i with its code", async (code, status) => {
    mocks.projects.start.mockRejectedValue(new DocsImportError(code));
    const response = await post("/projects/import", { repository: "acme/docs" });
    expect(response.status).toBe(status);
    expect(JSON.stringify(await response.json())).toContain(code);
  });
});

describe("GET /projects/import/:importId", () => {
  test("asks for the import of this person only", async () => {
    mocks.findOwnImport.mockImplementation(async (_env: unknown, input: { userId: string }) => (input.userId === OWNER ? dto : null));
    expect((await request(`/projects/import/${IMPORT}`)).status).toBe(404);
    mocks.userId = OWNER;
    const response = await request(`/projects/import/${IMPORT}`);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ import: dto });
  });

  test("an ID that is no UUID never reaches the database", async () => {
    expect((await request("/projects/import/nope")).status).toBe(404);
    expect(mocks.findOwnImport).not.toHaveBeenCalled();
  });
});

describe("/projects/:projectId/import", () => {
  const base = `/projects/${PROJECT}/import`;

  test("a stranger gets 404 on each route", async () => {
    as(null);
    expect((await request(base)).status).toBe(404);
    for (const path of ["sync", "url-check", "comparison", "accept-missing-urls"]) expect((await post(`${base}/${path}`)).status).toBe(404);
    for (const method of Object.values(mocks.projects)) expect(method).not.toHaveBeenCalled();
  });

  test("a viewer reads, and cannot sync, check, compare or accept", async () => {
    as("viewer");
    mocks.projects.read.mockResolvedValue({ import: null, latestSync: null, domainLocked: false });
    expect((await request(base)).status).toBe(200);
    for (const path of ["sync", "url-check", "comparison", "accept-missing-urls"]) expect((await post(`${base}/${path}`)).status).toBe(403);
  });

  test("an editor syncs and checks, but only an admin accepts missing URLs", async () => {
    as("editor");
    mocks.projects.sync.mockResolvedValue(dto);
    mocks.projects.checkUrls.mockResolvedValue({ total: 1 });
    expect((await post(`${base}/sync`)).status).toBe(202);
    expect(mocks.projects.sync).toHaveBeenCalledWith({ projectId: PROJECT, userId: MEMBER });
    expect((await post(`${base}/url-check`)).status).toBe(200);
    expect(mocks.projects.checkUrls).toHaveBeenLastCalledWith({ projectId: PROJECT, userId: MEMBER, urls: [] });
    expect((await post(`${base}/url-check`, { urls: ["https://docs.acme.com/a"] })).status).toBe(200);
    expect(mocks.projects.checkUrls).toHaveBeenLastCalledWith({
      projectId: PROJECT,
      userId: MEMBER,
      urls: ["https://docs.acme.com/a"],
    });
    expect((await post(`${base}/accept-missing-urls`)).status).toBe(403);

    as("admin");
    mocks.projects.acceptMissingUrls.mockResolvedValue({ total: 1 });
    expect((await post(`${base}/accept-missing-urls`)).status).toBe(200);
    expect(mocks.projects.acceptMissingUrls).toHaveBeenCalledWith(PROJECT);
  });

  test("an editor compares with the live site, by a public address only", async () => {
    as("editor");
    mocks.projects.compareWithSite.mockResolvedValue(dto);
    const response = await post(`${base}/comparison`, { siteUrl: "acme.com/docs?x=1" });
    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toEqual({ import: dto });
    expect(mocks.projects.compareWithSite).toHaveBeenLastCalledWith({ projectId: PROJECT, siteUrl: "https://acme.com/docs" });
    expect((await post(`${base}/comparison`)).status).toBe(202);
    expect(mocks.projects.compareWithSite).toHaveBeenLastCalledWith({ projectId: PROJECT, siteUrl: undefined });

    mocks.projects.compareWithSite.mockReset();
    for (const siteUrl of ["http://localhost:3000", "https://169.254.170.2/v2", "acme", 1]) {
      expect((await post(`${base}/comparison`, { siteUrl })).status).toBe(400);
    }
    expect(mocks.projects.compareWithSite).not.toHaveBeenCalled();
  });

  test("refuses a list that is too long, and a second sync", async () => {
    as("editor");
    expect((await post(`${base}/url-check`, { urls: Array(2_001).fill("/a") })).status).toBe(400);
    mocks.projects.sync.mockRejectedValue(new DocsImportError("import_in_progress"));
    expect((await post(`${base}/sync`)).status).toBe(409);
  });
});

describe("/projects/:projectId/import/adoption", () => {
  const path = `/projects/${PROJECT}/import/adoption`;
  const adoption = { adoptedAt: "2026-12-28T10:00:00.000Z", changeScope: "fix", firstRunPublished: false };

  test("an admin adopts with a scope, as the owner who pays for the run", async () => {
    as("admin");
    mocks.adoption.adopt.mockResolvedValue({ outcome: "adopted", adoption, start: { outcome: "started", job: { id: "job-1" } } });
    const response = await post(path, { changeScope: "fix" });

    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toEqual({ adoption, jobId: "job-1" });
    expect(mocks.adoption.adopt).toHaveBeenCalledWith({ projectId: PROJECT, ownerUserId: OWNER, actorUserId: MEMBER, changeScope: "fix" });
  });

  test("an editor cannot adopt or change the scope, because runs cost credits", async () => {
    as("editor");
    expect((await post(path, { changeScope: "fill" })).status).toBe(403);
    expect((await request(path, { method: "PATCH", body: { changeScope: "fill" } })).status).toBe(403);
    expect(mocks.adoption.adopt).not.toHaveBeenCalled();
    expect(mocks.adoption.setChangeScope).not.toHaveBeenCalled();
  });

  test.each([{}, { changeScope: "rewrite" }, { changeScope: "fix", extra: true }])("refuses the body %j", async (body) => {
    as("admin");
    expect((await post(path, body)).status).toBe(400);
    expect(mocks.adoption.adopt).not.toHaveBeenCalled();
  });

  test("a refused first run answers as a refused generation start", async () => {
    as("admin");
    mocks.adoption.adopt.mockResolvedValue({ outcome: "start_refused", start: { outcome: "repository_required" } });
    const response = await post(path, { changeScope: "fill" });
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ error: { details: { code: "repository_required" } } });
  });

  test.each([
    ["import_adopted", 409],
    ["repository_required", 409],
    ["import_not_ready", 409],
  ] as const)("%s answers %i with its code", async (code, status) => {
    as("admin");
    mocks.adoption.adopt.mockRejectedValue(new DocsImportError(code));
    const response = await post(path, { changeScope: "fill" });
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toMatchObject({ error: { details: { code } } });
  });

  test("an admin changes the scope later", async () => {
    as("admin");
    mocks.adoption.setChangeScope.mockResolvedValue({ ...adoption, changeScope: "refresh" });
    const response = await request(path, { method: "PATCH", body: { changeScope: "refresh" } });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ adoption: { ...adoption, changeScope: "refresh" } });
    expect(mocks.adoption.setChangeScope).toHaveBeenCalledWith(PROJECT, "refresh");
  });
});

describe("/imports", () => {
  const token = "a".repeat(43);

  test("a visitor starts a preview, counted by a key of the IP address", async () => {
    mocks.userId = null;
    mocks.previews.start.mockResolvedValue({ token, import: dto });
    const response = await post(
      "/imports",
      { repository: "acme/docs", entryPoint: "import_page" },
      { "cf-connecting-ip": "2001:db8:1:2:3:4:5:6" },
    );

    expect(response.status).toBe(202);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({ token, import: dto });
    const input = mocks.previews.start.mock.calls[0]?.[0] as { clientIpKey: string };
    expect(input).toMatchObject({ repository: "acme/docs", entryPoint: "import_page" });
    // One IPv6 customer has a whole /64, so the last half does not count.
    expect(input.clientIpKey).not.toContain("3:4:5:6");
  });

  test("the hourly limit answers 429", async () => {
    mocks.previews.start.mockRejectedValue(new DocsImportError("preview_limit_reached"));
    expect((await post("/imports", { repository: "acme/docs" })).status).toBe(429);
  });

  test("reads by token without a session, and never lets a cache keep it", async () => {
    mocks.userId = null;
    mocks.previews.read.mockResolvedValueOnce(dto).mockResolvedValueOnce(null);
    const response = await request(`/imports/${token}`);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await request(`/imports/${token}`)).status).toBe(404);

    mocks.previews.read.mockRejectedValue(new DocsImportError("import_expired"));
    expect((await request(`/imports/${token}`)).status).toBe(410);
  });

  test("a claim needs a session, and a second one answers 409", async () => {
    mocks.userId = null;
    expect((await post(`/imports/${token}/claim`)).status).toBe(401);
    expect(mocks.previews.claim).not.toHaveBeenCalled();

    mocks.userId = MEMBER;
    mocks.previews.claim.mockResolvedValueOnce(dto).mockRejectedValueOnce(new DocsImportError("import_already_claimed"));
    expect((await post(`/imports/${token}/claim`, { name: "Acme" })).status).toBe(200);
    expect(mocks.previews.claim).toHaveBeenCalledWith({ token, userId: MEMBER, team: null, name: "Acme", confirmOwnership: undefined });
    expect((await post(`/imports/${token}/claim`)).status).toBe(409);
  });

  test("an unknown error is no import answer", async () => {
    mocks.previews.read.mockRejectedValue(new Error("select * from docs_imports"));
    const response = await request(`/imports/${token}`);
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("docs_imports");
  });
});

describe("POST /imports/lookup", () => {
  test("answers what the link points to, without a session and without a cache", async () => {
    mocks.userId = null;
    mocks.previews.lookup.mockResolvedValue({ kind: "site", tool: "gitbook", siteUrl: "https://docs.acme.com/", siteName: "Acme", pageCount: 54, key: "docs.acme.com" });
    const response = await post("/imports/lookup", { link: "docs.acme.com" }, { "cf-connecting-ip": "1.2.3.4" });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    // The key of the source stays on the server.
    await expect(response.json()).resolves.toEqual({
      lookup: { kind: "site", tool: "gitbook", siteUrl: "https://docs.acme.com/", siteName: "Acme", pageCount: 54 },
    });
    expect(mocks.previews.lookup).toHaveBeenCalledWith({ link: "docs.acme.com", clientIpKey: expect.any(String) });
  });

  test.each([{}, { link: "" }, { link: "localhost" }, { link: "docs.acme.com", extra: 1 }])("refuses the body %j", async (body) => {
    expect((await post("/imports/lookup", body)).status).toBe(400);
    expect(mocks.previews.lookup).not.toHaveBeenCalled();
  });

  test("a site that refuses the reader answers with its code", async () => {
    mocks.previews.lookup.mockRejectedValue(new DocsImportError("docs_site_blocked"));
    const response = await post("/imports/lookup", { link: "docs.acme.com" });
    expect(response.status).toBe(422);
    expect(JSON.stringify(await response.json())).toContain("docs_site_blocked");
  });
});

describe("POST /projects/import/tool-requests", () => {
  test("records the request of the person once, with no answer body", async () => {
    const response = await post("/projects/import/tool-requests", { tool: "fern" });
    expect(response.status).toBe(204);
    expect(mocks.toolRequests.record).toHaveBeenCalledWith({ userId: MEMBER, tool: "fern" });
  });

  test("takes only a tool that Doxa does not import yet, and needs a session", async () => {
    expect((await post("/projects/import/tool-requests", { tool: "gitbook" })).status).toBe(400);
    mocks.userId = null;
    expect((await post("/projects/import/tool-requests", { tool: "fern" })).status).toBe(401);
    expect(mocks.toolRequests.record).not.toHaveBeenCalled();
  });
});
