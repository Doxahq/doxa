import { describe, expect, test } from "vitest";
import { containerGenerateRequestSchema, type ContainerGenerateRequest } from "@doxahq/contracts";
import {
  HOSTED_DOCS_QUALITY,
  HOSTED_WRITER_MAX_STEPS,
  HOSTED_WRITER_VALIDATION,
  hostedDocsQualityFailureAction,
  hostedPageFailureAction,
  resolvedPageConcurrency,
  resolvedWriterExploration,
} from "../src/generation-profile";

describe("generation profile helpers", () => {
  test("keeps hosted source validation enabled through final generation", () => {
    expect(HOSTED_WRITER_VALIDATION).toEqual({
      maxAttempts: 3,
      mdxCompile: true,
      timeoutMs: 10_000,
      targetedRepairClasses: [
        "mdx",
        "frontmatter",
        "length",
      ],
    });
    expect(HOSTED_DOCS_QUALITY).toEqual({
      enabled: true,
      maxRepairAttempts: 3,
      maxRepairAttemptsPerPage: 2,
    });
  });

  test("caps hosted agentic writer turns at the agent default", () => {
    expect(HOSTED_WRITER_MAX_STEPS).toBe(8);
  });

  test("defaults writer exploration to evidence-first unless agentic is explicitly requested", () => {
    expect(resolvedWriterExploration({})).toBe("evidence_first");
    expect(resolvedWriterExploration({
      DOXA_WRITER_EXPLORATION: "evidence_first",
    })).toBe("evidence_first");
    expect(resolvedWriterExploration({
      DOXA_WRITER_EXPLORATION: "unsupported",
    })).toBe("evidence_first");
    expect(resolvedWriterExploration({
      DOXA_WRITER_EXPLORATION: "agentic",
    })).toBe("agentic");
  });

  test("retries a hosted page twice, then skips it instead of stopping the run", () => {
    expect(hostedPageFailureAction({ retryCount: 0 })).toBe("retry");
    expect(hostedPageFailureAction({ retryCount: 1 })).toBe("retry");
    expect(hostedPageFailureAction({ retryCount: 2 })).toBe("skip");
    expect(hostedPageFailureAction({ retryCount: 0, retryBudgetExhausted: true })).toBe("skip");
  });

  test("repairs a hosted quality failure until its budget is gone, then skips the page", () => {
    expect(hostedDocsQualityFailureAction({ retryCount: 1 })).toBe("retry");
    expect(hostedDocsQualityFailureAction({ retryCount: 2, retryBudgetExhausted: true })).toBe("skip");
  });

  test("uses the ceiling of the adaptive writer limiter when the worker sends none", () => {
    expect(resolvedPageConcurrency(validRequest({}))).toBe(24);
  });

  test("accepts the deprecated REST extraction model of an older worker", () => {
    const modelConfig = { plannerModel: "planner", writerModel: "writer", restExtractionModel: "extractor" };

    expect(containerGenerateRequestSchema.safeParse(validRequest({ modelConfig })).success).toBe(true);
  });
});

function validRequest(overrides: Partial<ContainerGenerateRequest>): ContainerGenerateRequest {
  return {
    jobId: "11111111-1111-4111-8111-111111111111",
    repositoryFullName: "doxahq/doxa-demo",
    defaultBranch: "main",
    installationAccessToken: "install-token",
    modelProvider: "openrouter",
    modelApiKey: "openrouter-key",
    model: "x-ai/grok-4.5",
    generationProfile: "fast-mvp",
    siteId: "site-1",
    versionId: "version-1",
    projectSlug: "doxa-demo",
    projectName: "Doxa Demo",
    ...overrides,
  };
}

describe("structure review telemetry", () => {
  test("reports the share of pages that the review merged, moved or dropped", async () => {
    const { reviewDecisionTelemetry } = await import("../src/staged-generation");
    expect(reviewDecisionTelemetry({ keepCount: 7, mergeCount: 1, moveCount: 1, dropCount: 1 }))
      .toEqual({ keepCount: 7, mergeCount: 1, moveCount: 1, dropCount: 1, changedShare: 0.3 });
    expect(reviewDecisionTelemetry({ keepCount: 0, mergeCount: 0, moveCount: 0, dropCount: 0 }).changedShare).toBe(0);
  });
});
