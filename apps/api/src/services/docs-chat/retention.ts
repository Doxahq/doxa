import type { DbEnv } from "@doxahq/db";

import { DocsChatRepository } from "../../repositories/docs-chat";
import { DocsChatLogRepository } from "../../repositories/docs-chat-log";

/** Readers' questions are kept this long, then deleted with their answers. */
export const DOCS_CHAT_RETENTION_DAYS = 180;

/**
 * A usage settlement key is kept this long. A new try of the usage write
 * comes within seconds of the first, so one day is a wide margin.
 */
export const DOCS_CHAT_SETTLEMENT_RETENTION_MS = 86_400_000;

/** Batches per run, so one run stays short. A later run deletes the rest. */
const MAX_BATCHES = 10;

/**
 * Deletes conversations older than the retention period. It runs whether or
 * not logging is on, so turning logging off never leaves rows forever.
 */
export async function purgeDocsChatQuestions(env: DbEnv, now: Date = new Date()): Promise<number> {
  const repository = new DocsChatLogRepository(env);
  const cutoff = new Date(now.getTime() - DOCS_CHAT_RETENTION_DAYS * 86_400_000);
  let deleted = 0;
  for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
    const count = await repository.deleteOlderThan(cutoff);
    deleted += count;
    if (count === 0) break;
  }
  return deleted;
}

/** Deletes the usage settlement keys that no new try of a usage write can need. */
export async function purgeDocsChatUsageSettlements(env: DbEnv, now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - DOCS_CHAT_SETTLEMENT_RETENTION_MS);
  return new DocsChatRepository(env).deleteSettlementsBefore(cutoff);
}
