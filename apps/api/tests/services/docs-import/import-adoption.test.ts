import { describe, expect, it, vi } from "vitest";

// The service module reaches the generation dispatcher, which imports the Workers runtime.
vi.mock("cloudflare:workers", () => ({ WorkerEntrypoint: class {} }));

import type { DocsImportAdoption, ProjectImportState } from "../../../src/repositories/docs-import-adoptions";
import type { DocsImportRecord } from "../../../src/repositories/docs-imports";
import type { GenerationStartOutcome } from "../../../src/services/generation-start";
import { ImportAdoptionService, readAdoptionDto, type ImportAdoptionDependencies } from "../../../src/services/docs-import/import-adoption";

const PROJECT = "11111111-1111-4111-8111-111111111111";
const ADOPTED_AT = new Date("2026-12-28T10:00:00.000Z");

const READY_IMPORT = { status: "ready", adoptedAt: null } as DocsImportRecord;
const STARTED: GenerationStartOutcome = { outcome: "started", job: { id: "job-1" } as Extract<GenerationStartOutcome, { outcome: "started" }>["job"] };

function harness(overrides: {
  first?: Partial<DocsImportRecord> | null;
  sync?: Partial<DocsImportRecord> | null;
  repositoryId?: string | null;
  adopted?: boolean;
  start?: GenerationStartOutcome;
} = {}) {
  const deps = {
    adoptions: {
      adopt: vi.fn(async () => overrides.adopted ?? true),
      withdraw: vi.fn(async () => undefined),
      setChangeScope: vi.fn(async () => true),
      findAdoption: vi.fn(async (): Promise<DocsImportAdoption | null> => ({ adoptedAt: ADOPTED_AT, changeScope: "fix", adoptedVersionId: "version-1" })),
      findImportState: vi.fn(async (): Promise<ProjectImportState> => "first_run_pending"),
    },
    imports: {
      findProjectImport: vi.fn(async () => (overrides.first === null ? null : ({ ...READY_IMPORT, ...overrides.first } as DocsImportRecord))),
      findLatestSync: vi.fn(async () => (overrides.sync ? (overrides.sync as DocsImportRecord) : null)),
    },
    projects: { getForUser: vi.fn(async () => ({ githubRepositoryId: overrides.repositoryId === undefined ? "repo-1" : overrides.repositoryId })) },
    generations: { start: vi.fn(async () => overrides.start ?? STARTED) },
  } satisfies ImportAdoptionDependencies;
  return { deps, service: new ImportAdoptionService(deps) };
}

const adopt = (service: ImportAdoptionService) =>
  service.adopt({ projectId: PROJECT, ownerUserId: "owner-1", actorUserId: "admin-1", changeScope: "fix" });

describe("ImportAdoptionService.adopt", () => {
  it("records the adoption, then starts a seeded first run that the owner pays for", async () => {
    const { deps, service } = harness();
    await expect(adopt(service)).resolves.toEqual({
      outcome: "adopted",
      adoption: { adoptedAt: ADOPTED_AT.toISOString(), changeScope: "fix", firstRunPublished: false },
      start: STARTED,
    });
    expect(deps.adoptions.adopt).toHaveBeenCalledWith({ projectId: PROJECT, userId: "admin-1", changeScope: "fix" });
    expect(deps.generations.start).toHaveBeenCalledWith({
      userId: "owner-1",
      projectId: PROJECT,
      force: true,
      seed: true,
      startedBy: { userId: "admin-1", via: "web" },
    });
  });

  it.each([
    ["no import", { first: null }, "import_not_ready"],
    ["an import that still runs", { first: { status: "running" } }, "import_not_ready"],
    ["an adopted import", { first: { adoptedAt: ADOPTED_AT } }, "import_adopted"],
    ["a running sync", { sync: { status: "running" } }, "import_in_progress"],
    ["no linked repository", { repositoryId: null }, "repository_required"],
  ] as const)("refuses %s, and records nothing", async (_name, overrides, code) => {
    const { deps, service } = harness(overrides);
    await expect(adopt(service)).rejects.toMatchObject({ code });
    expect(deps.adoptions.adopt).not.toHaveBeenCalled();
    expect(deps.generations.start).not.toHaveBeenCalled();
  });

  it("starts no run when another person adopted at the same time", async () => {
    const { deps, service } = harness({ adopted: false });
    await expect(adopt(service)).rejects.toMatchObject({ code: "import_adopted" });
    expect(deps.generations.start).not.toHaveBeenCalled();
  });

  it("takes the adoption back when the first run does not start, so the site stays as it was", async () => {
    const refused: GenerationStartOutcome = { outcome: "paused" };
    const { deps, service } = harness({ start: refused });
    await expect(adopt(service)).resolves.toEqual({ outcome: "start_refused", start: refused });
    expect(deps.adoptions.withdraw).toHaveBeenCalledWith(PROJECT);
  });
});

describe("ImportAdoptionService.setChangeScope", () => {
  it("changes the scope of an adopted site", async () => {
    const { deps, service } = harness();
    await expect(service.setChangeScope(PROJECT, "refresh")).resolves.toMatchObject({ changeScope: "fix" });
    expect(deps.adoptions.setChangeScope).toHaveBeenCalledWith(PROJECT, "refresh");
  });

  it("refuses a site that nobody adopted", async () => {
    const { deps, service } = harness();
    deps.adoptions.setChangeScope.mockResolvedValue(false);
    await expect(service.setChangeScope(PROJECT, "fill")).rejects.toMatchObject({ code: "import_not_adopted" });
  });
});

describe("readAdoptionDto", () => {
  it("says that the first run is published once the site left the pending state", async () => {
    const { deps } = harness();
    deps.adoptions.findImportState.mockResolvedValue("adopted");
    await expect(readAdoptionDto(deps.adoptions, PROJECT)).resolves.toMatchObject({ firstRunPublished: true });
  });

  it("answers null for a site that nobody adopted", async () => {
    const { deps } = harness();
    deps.adoptions.findAdoption.mockResolvedValue(null);
    await expect(readAdoptionDto(deps.adoptions, PROJECT)).resolves.toBeNull();
  });
});
