import type { AgentUsageRecord } from "@doxahq/agent/core";

/** Receives the cost of each model call. `stop` ends the answer, for example when the meter's cap is reached. */
export type ModelCostSink = (call: { callId: string; costUsd: number }) => Promise<{ stop: boolean }> | { stop: boolean };

export interface CostGuard {
  readonly totalUsd: number;
  readonly stopped: boolean;
  /** The agent's usage callback. */
  record(record: AgentUsageRecord): Promise<void>;
}

/**
 * Adds up the model cost of one answer, and calls `stop` once the total passes
 * the limit or the sink says to stop. A call without a reported cost counts 0.
 */
export function createCostGuard(limitUsd: number, sink: ModelCostSink | undefined, stop: () => void): CostGuard {
  let totalUsd = 0;
  let stopped = false;
  return {
    get totalUsd() {
      return totalUsd;
    },
    get stopped() {
      return stopped;
    },
    async record(record) {
      const costUsd = record.usage.cost ?? 0;
      totalUsd += costUsd;
      const meter = sink ? await sink({ callId: record.callId, costUsd }) : { stop: false };
      if (!stopped && (meter.stop || totalUsd > limitUsd)) {
        stopped = true;
        stop();
      }
    },
  };
}
