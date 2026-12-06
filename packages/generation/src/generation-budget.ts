/** One kind of write group: its pages, its group size and the timeout of one group. */
export interface WriteGroupBudget {
  pageCount: number;
  /** Pages in one write batch, which is one Workflow step. */
  pagesPerBatch: number;
  pageBatchTimeoutMs: number;
}

export interface WritingStageBudgetInput extends WriteGroupBudget {
  /** Number of write batches dispatched in parallel. Default 1. */
  batchParallelism?: number;
  /**
   * Template-rendered pages, when the caller writes them in their own,
   * larger groups. `pageCount` then counts only the model-written pages.
   */
  templatePages?: WriteGroupBudget;
}

export function planPageBatches(pageIds: readonly string[], pagesPerBatch: number): string[][] {
  assertPositiveInteger(pagesPerBatch, "Pages per batch");

  const batches: string[][] = [];
  for (let index = 0; index < pageIds.length; index += pagesPerBatch) {
    batches.push(pageIds.slice(index, index + pagesPerBatch));
  }
  return batches;
}

/**
 * The longest the write stage can take: the batch waves of the model pages,
 * then the batch waves of the template pages, each wave one batch timeout.
 */
export function writingStageTimeoutMs(input: WritingStageBudgetInput): number {
  const batchParallelism = input.batchParallelism ?? 1;
  assertPositiveInteger(batchParallelism, "Batch parallelism");

  return writeGroupBudgets(input).reduce(
    (totalMs, group) =>
      totalMs + Math.ceil(batchCountOf(group) / batchParallelism) * group.pageBatchTimeoutMs,
    0,
  );
}

/**
 * The time limit of a run once its plan is known: the configured limit, plus
 * the time that the write groups and the finalization can take. A large plan
 * gets more time, so the number of pages never stops a run. The value must
 * not depend on the clock, because a Workflow computes it again on a replay.
 */
export function runTimeoutForPlanMs(input: {
  overallTimeoutMs: number;
  finalizationTimeoutMs: number;
  writing: WritingStageBudgetInput;
}): number {
  assertPositiveDuration(input.overallTimeoutMs, "Overall timeout");
  assertPositiveDuration(input.finalizationTimeoutMs, "Finalization timeout");
  return input.overallTimeoutMs + writingStageTimeoutMs(input.writing) + input.finalizationTimeoutMs;
}

function writeGroupBudgets(input: WritingStageBudgetInput): WriteGroupBudget[] {
  const groups = input.templatePages ? [input, input.templatePages] : [input];
  for (const group of groups) {
    assertNonNegativeInteger(group.pageCount, "Page count");
    assertPositiveInteger(group.pagesPerBatch, "Pages per batch");
    assertPositiveDuration(group.pageBatchTimeoutMs, "Page batch timeout");
  }
  return groups;
}

function batchCountOf(group: WriteGroupBudget): number {
  return Math.ceil(group.pageCount / group.pagesPerBatch);
}

function assertPositiveInteger(value: number, label: string): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${label} must be a positive integer.`);
  }
}

function assertNonNegativeInteger(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer.`);
  }
}

function assertPositiveDuration(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${label} must be a positive duration.`);
  }
}
