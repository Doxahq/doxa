import {
  EDITOR_CONTENT_GENERATION_MESSAGE,
  UNCHANGED_SOURCE_INSTRUCTIONS_UNKNOWN_MESSAGE,
  type GenerationExecutionConfig,
  type GenerationJobDto,
} from "@doxahq/contracts";
import { describe, expect, test, vi } from "vitest";
import {
  ProductionGenerationAdmissionService,
  type ProductionGenerationBaseline,
} from "../../src/services/production-generation-admission";
import { recordingProductAnalytics } from "../support/recording-product-analytics";

const executionConfig: GenerationExecutionConfig = {
  plannerModel: "x-ai/grok-4.5:nitro",
  writerModel: "moonshotai/kimi-k2.6:nitro",
  generationProfile: "full-prod",
  planningFingerprint: "planning-v1",
  writingFingerprint: "writing-v1",
  generatorFingerprint:
    "doxabot-v1:x-ai/grok-4.5:full-prod:100",
};

const baselineState = {
  siteId: "site-1",
  generationStatePrefix: "sites/site-1/generation-state/11111111-1111-4111-8111-111111111111",
};

describe("production generation admission", () => {
  test("captures the exact default-branch revision and compatible baseline", async () => {
    const targetRevision = "b".repeat(40);
    const targetTreeHash = "c".repeat(40);
    const baseline: ProductionGenerationBaseline = {
      versionId: "11111111-1111-4111-8111-111111111111",
      sourceRevision: "a".repeat(40),
      sourceTreeHash: "d".repeat(40),
      generatorFingerprint: executionConfig.generatorFingerprint,
      ...baselineState,
    };
    const resolveTarget = vi.fn(async () => ({
      revision: targetRevision,
      treeHash: targetTreeHash,
    }));
    const findCompatiblePublished = vi.fn(async () => baseline);
    const create = vi.fn(async () => ({
      outcome: "created" as const,
      job: queuedJob(),
    }));
    const service = new ProductionGenerationAdmissionService({
      source: { resolveTarget },
      baselines: {
        findCompatiblePublished,
        handWrittenVersion: noHandWrittenVersion,
      },
      jobs: { create },
      instructions: instructionsUnchanged(),
      executionConfig,
    });

    await service.admit({
      projectId: "project-1",
      userId: "user-1",
    });

    expect(findCompatiblePublished).toHaveBeenCalledWith({
      projectId: "project-1",
    });
    expect(create).toHaveBeenCalledWith({
      projectId: "project-1",
      userId: "user-1",
      trigger: "manual",
      baselineRevision: "a".repeat(40),
      targetRevision,
      sourceTreeHash: targetTreeHash,
      baselineVersionId: baseline.versionId,
      seedVersionId: null,
      ...executionConfig,
    });
  });

  test("uses the target itself as the checkout baseline when no compatible state exists", async () => {
    const targetRevision = "c".repeat(40);
    const targetTreeHash = "d".repeat(40);
    const create = vi.fn(async () => ({
      outcome: "created" as const,
      job: queuedJob(),
    }));
    const service = new ProductionGenerationAdmissionService({
      source: {
          resolveTarget: vi.fn(async () => ({
          revision: targetRevision,
          treeHash: targetTreeHash,
        })),
      },
      baselines: {
        findCompatiblePublished: vi.fn(async () => null),
        handWrittenVersion: noHandWrittenVersion,
      },
      jobs: { create },
      instructions: instructionsUnchanged(),
      executionConfig,
    });

    await service.admit({
      projectId: "project-1",
      userId: "user-1",
    });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        baselineRevision: targetRevision,
        targetRevision,
        sourceTreeHash: targetTreeHash,
        baselineVersionId: null,
      }),
    );
  });

  test("requires confirmation when source content and generation configuration are unchanged", async () => {
    const revision = "a".repeat(40);
    const treeHash = "b".repeat(40);
    const create = vi.fn();
    const service = new ProductionGenerationAdmissionService({
      source: {
        resolveTarget: vi.fn(async () => ({ revision, treeHash })),
      },
      baselines: {
        findCompatiblePublished: vi.fn(async () => ({
          versionId: "11111111-1111-4111-8111-111111111111",
          sourceRevision: revision,
          sourceTreeHash: treeHash,
          generatorFingerprint: executionConfig.generatorFingerprint,
          ...baselineState,
        })),
        handWrittenVersion: noHandWrittenVersion,
      },
      jobs: { create },
      instructions: instructionsUnchanged(),
      executionConfig,
    });

    await expect(service.admit({
      projectId: "project-1",
      userId: "user-1",
      force: false,
    })).resolves.toEqual({
      outcome: "confirmation_required",
      reason: "unchanged_source",
      message:
        "The repository content, Doxabot instructions, and generation configuration have not changed since the current production deployment. A new generation will likely produce the same documentation.",
    });
    expect(create).not.toHaveBeenCalled();
  });

  test("creates a forced generation when source content is unchanged", async () => {
    const revision = "a".repeat(40);
    const treeHash = "b".repeat(40);
    const create = vi.fn(async () => ({
      outcome: "created" as const,
      job: queuedJob(),
    }));
    const service = new ProductionGenerationAdmissionService({
      source: {
        resolveTarget: vi.fn(async () => ({ revision, treeHash })),
      },
      baselines: {
        findCompatiblePublished: vi.fn(async () => ({
          versionId: "11111111-1111-4111-8111-111111111111",
          sourceRevision: revision,
          sourceTreeHash: treeHash,
          generatorFingerprint: executionConfig.generatorFingerprint,
          ...baselineState,
        })),
        handWrittenVersion: noHandWrittenVersion,
      },
      jobs: { create },
      instructions: instructionsUnchanged(),
      executionConfig,
    });

    await expect(service.admit({
      projectId: "project-1",
      userId: "user-1",
      force: true,
    })).resolves.toMatchObject({ outcome: "created" });
    expect(create).toHaveBeenCalledOnce();
  });

  test("creates a generation when the generator configuration changed", async () => {
    const revision = "a".repeat(40);
    const treeHash = "b".repeat(40);
    const create = vi.fn(async () => ({
      outcome: "created" as const,
      job: queuedJob(),
    }));
    const service = new ProductionGenerationAdmissionService({
      source: {
        resolveTarget: vi.fn(async () => ({ revision, treeHash })),
      },
      baselines: {
        findCompatiblePublished: vi.fn(async () => ({
          versionId: "11111111-1111-4111-8111-111111111111",
          sourceRevision: revision,
          sourceTreeHash: treeHash,
          generatorFingerprint: "older-generator",
          ...baselineState,
        })),
        handWrittenVersion: noHandWrittenVersion,
      },
      jobs: { create },
      instructions: instructionsUnchanged(),
      executionConfig,
    });

    await expect(service.admit({
      projectId: "project-1",
      userId: "user-1",
      force: false,
    })).resolves.toMatchObject({ outcome: "created" });
    expect(create).toHaveBeenCalledOnce();
  });

  test("starts without asking when only the instructions changed", async () => {
    const revision = "a".repeat(40);
    const treeHash = "b".repeat(40);
    const baseline = {
      versionId: "11111111-1111-4111-8111-111111111111",
      sourceRevision: revision,
      sourceTreeHash: treeHash,
      generatorFingerprint: executionConfig.generatorFingerprint,
      ...baselineState,
    };
    const create = vi.fn(async () => ({
      outcome: "created" as const,
      job: queuedJob(),
    }));
    const changedSincePublished = vi.fn(async () => "changed" as const);
    const service = new ProductionGenerationAdmissionService({
      source: {
        resolveTarget: vi.fn(async () => ({ revision, treeHash })),
      },
      baselines: {
        findCompatiblePublished: vi.fn(async () => baseline),
        handWrittenVersion: noHandWrittenVersion,
      },
      jobs: { create },
      instructions: { changedSincePublished },
      executionConfig,
    });

    await expect(service.admit({
      projectId: "project-1",
      userId: "user-1",
      force: false,
    })).resolves.toMatchObject({ outcome: "created" });
    expect(changedSincePublished).toHaveBeenCalledWith({
      projectId: "project-1",
      baseline,
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        baselineVersionId: baseline.versionId,
        baselineRevision: revision,
        targetRevision: revision,
      }),
    );
  });

  test("asks first with a neutral message when the instructions cannot be checked", async () => {
    const create = vi.fn(async () => ({
      outcome: "created" as const,
      job: queuedJob(),
    }));
    const service = new ProductionGenerationAdmissionService({
      source: {
        resolveTarget: vi.fn(async () => ({ revision: "a".repeat(40), treeHash: "b".repeat(40) })),
      },
      baselines: {
        findCompatiblePublished: vi.fn(async () => ({
          versionId: "11111111-1111-4111-8111-111111111111",
          sourceRevision: "a".repeat(40),
          sourceTreeHash: "b".repeat(40),
          generatorFingerprint: executionConfig.generatorFingerprint,
          ...baselineState,
        })),
        handWrittenVersion: noHandWrittenVersion,
      },
      jobs: { create },
      instructions: { changedSincePublished: vi.fn(async () => "unknown" as const) },
      executionConfig,
    });

    await expect(service.admit({ projectId: "project-1", userId: "user-1" })).resolves.toEqual({
      outcome: "confirmation_required",
      reason: "unchanged_source",
      message: UNCHANGED_SOURCE_INSTRUCTIONS_UNKNOWN_MESSAGE,
    });
    expect(UNCHANGED_SOURCE_INSTRUCTIONS_UNKNOWN_MESSAGE).not.toMatch(/instructions[^.]*have not changed/);
    expect(create).not.toHaveBeenCalled();
  });

  test("does not read the instructions when the source changed", async () => {
    const changedSincePublished = vi.fn(async () => "unchanged" as const);
    const service = new ProductionGenerationAdmissionService({
      source: {
        resolveTarget: vi.fn(async () => ({
          revision: "c".repeat(40),
          treeHash: "d".repeat(40),
        })),
      },
      baselines: {
        findCompatiblePublished: vi.fn(async () => ({
          versionId: "11111111-1111-4111-8111-111111111111",
          sourceRevision: "a".repeat(40),
          sourceTreeHash: "b".repeat(40),
          generatorFingerprint: executionConfig.generatorFingerprint,
          ...baselineState,
        })),
        handWrittenVersion: noHandWrittenVersion,
      },
      jobs: {
        create: vi.fn(async () => ({
          outcome: "created" as const,
          job: queuedJob(),
        })),
      },
      instructions: { changedSincePublished },
      executionConfig,
    });

    await service.admit({ projectId: "project-1", userId: "user-1" });

    expect(changedSincePublished).not.toHaveBeenCalled();
  });

  test("asks before the first generation replaces hand-written pages", async () => {
    const create = vi.fn();
    const service = new ProductionGenerationAdmissionService({
      source: {
        resolveTarget: vi.fn(async () => ({
          revision: "c".repeat(40),
          treeHash: "d".repeat(40),
        })),
      },
      baselines: {
        findCompatiblePublished: vi.fn(async () => null),
        handWrittenVersion: vi.fn(async () => "editor-version-1"),
      },
      jobs: { create },
      instructions: instructionsUnchanged(),
      executionConfig,
    });

    await expect(
      service.admit({ projectId: "project-1", userId: "user-1" }),
    ).resolves.toEqual({
      outcome: "confirmation_required",
      reason: "editor_content",
      message: EDITOR_CONTENT_GENERATION_MESSAGE,
    });
    expect(create).not.toHaveBeenCalled();
  });

  test("starts a seeded run from the hand-written version when asked", async () => {
    const create = vi.fn(async () => ({
      outcome: "created" as const,
      job: queuedJob(),
    }));
    const service = new ProductionGenerationAdmissionService({
      source: {
        resolveTarget: vi.fn(async () => ({
          revision: "c".repeat(40),
          treeHash: "d".repeat(40),
        })),
      },
      baselines: {
        findCompatiblePublished: vi.fn(async () => null),
        handWrittenVersion: vi.fn(async () => "editor-version-1"),
      },
      jobs: { create },
      instructions: instructionsUnchanged(),
      executionConfig,
    });

    await service.admit({
      projectId: "project-1",
      userId: "user-1",
      force: true,
      seed: true,
    });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        baselineVersionId: null,
        seedVersionId: "editor-version-1",
      }),
    );
  });

  test("always seeds the first run of an adopted site, without asking again", async () => {
    const create = vi.fn(async () => ({
      outcome: "created" as const,
      job: queuedJob(),
    }));
    const importState = vi.fn(async () => "first_run_pending" as const);
    const service = new ProductionGenerationAdmissionService({
      source: {
        resolveTarget: vi.fn(async () => ({
          revision: "c".repeat(40),
          treeHash: "d".repeat(40),
        })),
      },
      baselines: {
        findCompatiblePublished: vi.fn(async () => null),
        handWrittenVersion: vi.fn(async () => "import-version-1"),
      },
      jobs: { create },
      instructions: instructionsUnchanged(),
      executionConfig,
      importState,
    });

    await service.admit({ projectId: "project-1", userId: "user-1" });

    expect(importState).toHaveBeenCalledWith("project-1");
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ baselineVersionId: null, seedVersionId: "import-version-1" }),
    );
  });

  test("starts over hand-written pages once the person confirms", async () => {
    const create = vi.fn(async () => ({
      outcome: "created" as const,
      job: queuedJob(),
    }));
    const service = new ProductionGenerationAdmissionService({
      source: {
        resolveTarget: vi.fn(async () => ({
          revision: "c".repeat(40),
          treeHash: "d".repeat(40),
        })),
      },
      baselines: {
        findCompatiblePublished: vi.fn(async () => null),
        handWrittenVersion: vi.fn(async () => "editor-version-1"),
      },
      jobs: { create },
      instructions: instructionsUnchanged(),
      executionConfig,
    });

    await service.admit({
      projectId: "project-1",
      userId: "user-1",
      force: true,
    });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ baselineVersionId: null, seedVersionId: null }),
    );
  });
});

describe("production generation admission analytics", () => {
  function analyticsService(options: { baseline: ProductionGenerationBaseline | null; created?: "created" | "already_active" }) {
    const recording = recordingProductAnalytics();
    const service = new ProductionGenerationAdmissionService({
      source: { resolveTarget: async () => ({ revision: "b".repeat(40), treeHash: "c".repeat(40) }) },
      baselines: { findCompatiblePublished: async () => options.baseline, handWrittenVersion: noHandWrittenVersion },
      jobs: { create: async () => ({ outcome: options.created ?? ("created" as const), job: queuedJob() }) },
      instructions: instructionsUnchanged(),
      executionConfig,
      analytics: recording.analytics,
    });
    return { service, recording };
  }

  test("reports generation_started for the person who started the run, warm when a baseline exists", async () => {
    const { service, recording } = analyticsService({
      baseline: { versionId: "11111111-1111-4111-8111-111111111111", sourceRevision: "a".repeat(40), sourceTreeHash: "d".repeat(40), generatorFingerprint: "old", ...baselineState },
    });
    await service.admit({ projectId: "project-1", userId: "owner-1", startedBy: { userId: "member-1", via: "web" } });
    expect(await recording.events()).toEqual([
      {
        kind: "event",
        event: "generation_started",
        distinctId: "member-1",
        properties: { trigger: "manual", run: "warm", via: "web" },
        groups: { project: "project-1" },
      },
    ]);
  });

  test("a merge run counts for the owner, cold without a baseline", async () => {
    const { service, recording } = analyticsService({ baseline: null });
    await service.admit({ projectId: "project-1", userId: "owner-1", trigger: "merge" });
    expect((await recording.events())[0]).toMatchObject({ distinctId: "owner-1", properties: { trigger: "merge", run: "cold" } });
  });

  test("reports nothing when another run is already active", async () => {
    const { service, recording } = analyticsService({ baseline: null, created: "already_active" });
    await service.admit({ projectId: "project-1", userId: "owner-1" });
    expect(await recording.events()).toEqual([]);
  });
});

function queuedJob(): GenerationJobDto {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    projectId: "project-1",
    status: "queued",
    docsVersionId: null,
    errorMessage: null,
    createdAt: "2026-07-25T12:00:00.000Z",
    updatedAt: "2026-07-25T12:00:00.000Z",
  };
}

function instructionsUnchanged() {
  return { changedSincePublished: vi.fn(async () => "unchanged" as const) };
}

async function noHandWrittenVersion(): Promise<string | null> {
  return null;
}

describe("production generation admission with the credit meter (billing spec 10.5)", () => {
  function meteredService(options: {
    verdict: Awaited<ReturnType<NonNullable<ConstructorParameters<typeof ProductionGenerationAdmissionService>[0]["metering"]>["admit"]>>;
    created?: "created" | "already_active";
    baseline?: ProductionGenerationBaseline | null;
    trigger?: "manual" | "merge";
  }) {
    const admit = vi.fn(async () => options.verdict);
    const abandon = vi.fn(async () => undefined);
    const create = vi.fn(async () => ({ outcome: options.created ?? ("created" as const), job: queuedJob() }));
    const service = new ProductionGenerationAdmissionService({
      source: { resolveTarget: async () => ({ revision: "b".repeat(40), treeHash: "c".repeat(40) }) },
      baselines: { findCompatiblePublished: async () => options.baseline ?? null, handWrittenVersion: noHandWrittenVersion },
      jobs: { create },
      instructions: instructionsUnchanged(),
      executionConfig,
      metering: { mode: "on", admit, abandon },
      runModels: (config) => [config.plannerModel, config.writerModel, "fallback-model"],
    });
    return { service, admit, abandon, create };
  }

  test("holds credits for the job ID first, then creates the job with it", async () => {
    const { service, admit, create, abandon } = meteredService({
      verdict: { kind: "admitted", metered: true, capCredits: 3_000, reservationId: "hold-1" },
    });
    await expect(service.admit({ projectId: "project-1", userId: "user-1" })).resolves.toMatchObject({ outcome: "created" });
    const run = (admit.mock.calls[0] as unknown as [{ jobId: string }])[0];
    expect(run).toMatchObject({
      projectId: "project-1",
      action: "generation.run",
      models: [executionConfig.plannerModel, executionConfig.writerModel, "fallback-model"],
    });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ id: run.jobId }));
    expect(abandon).not.toHaveBeenCalled();
  });

  test("a refusal creates no job and returns the billing error", async () => {
    const { PlanLimitError } = await import("@doxahq/billing");
    const error = new PlanLimitError({ key: "ai.doxa_agent", limit: false, used: null });
    const { service, create } = meteredService({ verdict: { kind: "refused", error } });
    await expect(service.admit({ projectId: "project-1", userId: "user-1" })).resolves.toEqual({ outcome: "billing_refused", error });
    expect(create).not.toHaveBeenCalled();
  });

  const warmBaseline: ProductionGenerationBaseline = {
    versionId: "11111111-1111-4111-8111-111111111111",
    sourceRevision: "a".repeat(40),
    sourceTreeHash: "d".repeat(40),
    generatorFingerprint: executionConfig.generatorFingerprint,
    ...baselineState,
  };

  test("another active run frees the hold; a warm merge run is a doxabot.run (decision D7)", async () => {
    const { service, admit, abandon } = meteredService({
      verdict: { kind: "admitted", metered: true, capCredits: 500, reservationId: "hold-1" },
      created: "already_active",
      baseline: warmBaseline,
    });
    await service.admit({ projectId: "project-1", userId: "user-1", trigger: "merge" });
    const run = (admit.mock.calls[0] as unknown as [{ jobId: string; action: string; features: string[] }])[0];
    expect(run.action).toBe("doxabot.run");
    expect(run.features).toEqual(["ai.doxabot"]);
    expect(abandon).toHaveBeenCalledWith(run.jobId, expect.objectContaining({ reservationId: "hold-1" }));
  });

  test("a cold merge run (no compatible published baseline) is a generation.run", async () => {
    const { service, admit, create } = meteredService({ verdict: { kind: "admitted", metered: true, capCredits: 3_000, reservationId: "hold-1" } });
    await service.admit({ projectId: "project-1", userId: "user-1", trigger: "merge" });
    const run = (admit.mock.calls[0] as unknown as [{ jobId: string; action: string; features: string[] }])[0];
    expect(run.action).toBe("generation.run");
    expect(run.features).toEqual(["ai.doxabot", "ai.doxa_agent"]);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ id: run.jobId, baselineVersionId: null }));
  });

  test("a manual run is a generation.run with or without a baseline", async () => {
    for (const baseline of [null, warmBaseline]) {
      const { service, admit } = meteredService({ verdict: { kind: "admitted", metered: true, capCredits: 3_000, reservationId: "hold-1" }, baseline });
      await service.admit({ projectId: "project-1", userId: "user-1", force: true });
      const run = (admit.mock.calls[0] as unknown as [{ action: string; features: string[] }])[0];
      expect(run.action).toBe("generation.run");
      expect(run.features).toEqual(["ai.doxa_agent"]);
    }
  });
});

describe("production generation admission with the repository size limit", () => {
  function sizedService(sizeKb: number | undefined, maxRepositorySizeKb: number | undefined = 1_048_576) {
    const admit = vi.fn(async () => ({ kind: "admitted" as const, metered: true, capCredits: 3_000, reservationId: "hold-1" }));
    const create = vi.fn(async () => ({ outcome: "created" as const, job: queuedJob() }));
    const findCompatiblePublished = vi.fn(async () => null);
    const service = new ProductionGenerationAdmissionService({
      source: { resolveTarget: async () => ({ revision: "b".repeat(40), treeHash: "c".repeat(40), sizeKb }) },
      baselines: { findCompatiblePublished, handWrittenVersion: noHandWrittenVersion },
      jobs: { create },
      instructions: instructionsUnchanged(),
      executionConfig,
      metering: { mode: "on", admit, abandon: vi.fn(async () => undefined) },
      maxRepositorySizeKb,
    });
    return { service, admit, create, findCompatiblePublished };
  }

  test("refuses a repository above the limit before credits, baselines or a job", async () => {
    const { service, admit, create, findCompatiblePublished } = sizedService(1_572_864);
    await expect(service.admit({ projectId: "project-1", userId: "user-1", force: true })).resolves.toEqual({
      outcome: "repository_too_large",
      sizeKb: 1_572_864,
      limitKb: 1_048_576,
      message: "This repository is 1.5 GB. Doxa generates docs for repositories up to 1 GB.",
    });
    expect(admit).not.toHaveBeenCalled();
    expect(findCompatiblePublished).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  test("admits a repository at the limit, and a source that does not know the size", async () => {
    for (const sizeKb of [1_048_576, undefined]) {
      const { service, create } = sizedService(sizeKb);
      await expect(service.admit({ projectId: "project-1", userId: "user-1" })).resolves.toMatchObject({ outcome: "created" });
      expect(create).toHaveBeenCalled();
    }
  });

  test("uses a lower configured limit", async () => {
    const { service } = sizedService(2_048, 1_024);
    await expect(service.admit({ projectId: "project-1", userId: "user-1" })).resolves.toMatchObject({
      outcome: "repository_too_large",
      message: "This repository is 2 MB. Doxa generates docs for repositories up to 1 MB.",
    });
  });
});
