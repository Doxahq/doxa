import type { ContainerGenerateRequest } from "@doxahq/contracts";
import type {
  DocsQualityValidationConfig,
  DocumentationStructure,
  PageFailureAction,
  PageGenerationFailure,
  WriterExplorationMode,
  WriterValidationConfig,
} from "@doxahq/agent";
import {
  DEFAULT_WRITER_MAX_STEPS,
  DEFAULT_WRITER_WIDTH_POLICY,
} from "@doxahq/agent";

/**
 * The most page writers one job runs at once. The worker usually sends its
 * own ceiling; the adaptive limiter starts lower and grows toward it.
 */
export const DEFAULT_PAGE_CONCURRENCY = DEFAULT_WRITER_WIDTH_POLICY.max;
export const HOSTED_WRITER_EXPLORATION = resolvedWriterExploration();
/** Model turns of one agentic writer attempt, the forced final turn included. */
export const HOSTED_WRITER_MAX_STEPS = DEFAULT_WRITER_MAX_STEPS;
export const HOSTED_WRITER_VALIDATION: WriterValidationConfig = {
  maxAttempts: 3,
  mdxCompile: true,
  timeoutMs: 10_000,
  targetedRepairClasses: [
    "mdx",
    "frontmatter",
    "length",
  ],
};
export const HOSTED_DOCS_QUALITY: DocsQualityValidationConfig = {
  enabled: true,
  maxRepairAttempts: 3,
  maxRepairAttemptsPerPage: 2,
};

export function resolvedWriterExploration(
  env: Record<string, string | undefined> = process.env,
): WriterExplorationMode {
  return env.DOXA_WRITER_EXPLORATION === "agentic"
    ? "agentic"
    : "evidence_first";
}

/**
 * A failing page retries once with the writer model, then once with the
 * fallback model. After that it is skipped: the page is the unit of
 * failure, and the workflow decides whether the run still succeeds.
 */
export const HOSTED_PAGE_FAILURE_MAX_RETRIES = 2;

type FailureRetryState = Pick<PageGenerationFailure, "retryCount" | "retryBudgetExhausted">;

export function hostedPageFailureAction(failure: FailureRetryState): PageFailureAction {
  return !failure.retryBudgetExhausted &&
      failure.retryCount < HOSTED_PAGE_FAILURE_MAX_RETRIES
    ? "retry"
    : "skip";
}

/** Quality repairs have their own budgets; a page that exhausts them is skipped. */
export function hostedDocsQualityFailureAction(failure: FailureRetryState): PageFailureAction {
  return failure.retryBudgetExhausted ? "skip" : "retry";
}

export function resolvedPageConcurrency(input: ContainerGenerateRequest): number {
  return input.pageConcurrency ?? DEFAULT_PAGE_CONCURRENCY;
}

export function countStructurePages(structure: DocumentationStructure): number {
  return structure.sections.reduce(
    (sectionTotal, section) => sectionTotal + section.pages.length,
    0,
  );
}
