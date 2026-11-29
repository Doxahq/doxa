import { createDb, schema } from "@doxahq/db";
import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { DocsChatRepository, type DocsChatUsageRecord } from "../../src/repositories/docs-chat";

/**
 * The daily chat counters on a real Postgres, because the point is how two
 * writes of one answer resolve in the database. To run it, migrate an empty
 * database and set DOCS_CHAT_TEST_DATABASE_URL. It deletes only the rows
 * that it made.
 */
const databaseUrl = process.env.DOCS_CHAT_TEST_DATABASE_URL;

const usage = schema.docsChatUsageDaily;
const settlements = schema.docsChatUsageSettlements;

describe.skipIf(!databaseUrl)("docs chat usage counters", () => {
  // Vitest runs this body for a skipped suite too. The client connects only on
  // its first query, so a placeholder address is safe without a test database.
  const env = { DATABASE_URL: databaseUrl ?? "postgresql://not-set.invalid/skipped" } as never;
  const db = createDb(env);
  const repository = new DocsChatRepository(env);
  const DAY = "2026-11-29";
  // The counters have no foreign keys, so the test needs no site rows.
  const siteIds: string[] = [];
  const answerIds: string[] = [];

  afterAll(async () => {
    if (siteIds.length > 0) await db.delete(usage).where(inArray(usage.siteId, siteIds));
    if (answerIds.length > 0) await db.delete(settlements).where(inArray(settlements.answerId, answerIds));
  });

  function newSite(): { siteId: string; projectId: string } {
    const siteId = crypto.randomUUID();
    siteIds.push(siteId);
    return { siteId, projectId: crypto.randomUUID() };
  }

  /** Reserves one answer's price, as admission does, and returns the answer's record. */
  async function admitted(
    site: { siteId: string; projectId: string },
    result: Pick<DocsChatUsageRecord, "outcome" | "creditsUsed">,
  ): Promise<DocsChatUsageRecord> {
    const reserved = await repository.reserveAnswerCredits({
      ...site,
      day: DAY,
      monthStart: "2026-11-01",
      price: 5,
      dailyCap: null,
      monthlyCap: 1_000,
      dailyRunCap: 100,
    });
    expect(reserved).toBe("reserved");
    const answerId = crypto.randomUUID();
    answerIds.push(answerId);
    return { ...site, ...result, answerId, day: DAY, reservedCredits: 5 };
  }

  async function dayOf(siteId: string) {
    const [row] = await db
      .select({ questions: usage.questions, answered: usage.answered, noAnswer: usage.noAnswer, creditsUsed: usage.creditsUsed })
      .from(usage)
      .where(eq(usage.siteId, siteId));
    return row;
  }

  // A new try after a lost database reply runs the same write again.
  it("counts an answer once when its write runs twice", async () => {
    const site = newSite();
    const answered = await admitted(site, { outcome: "answered", creditsUsed: 5 });
    const unanswered = await admitted(site, { outcome: "no_answer", creditsUsed: 0 });

    await repository.recordAnswer(answered);
    await repository.recordAnswer(answered);
    await repository.recordAnswer(unanswered);
    await repository.recordAnswer(unanswered);

    // 10 credits reserved, and the unanswered question gave its 5 back once.
    expect(await dayOf(site.siteId)).toEqual({ questions: 2, answered: 1, noAnswer: 1, creditsUsed: 5 });
  });

  it("counts an answer once when two writes of it run at the same time", async () => {
    const site = newSite();
    const unanswered = await admitted(site, { outcome: "no_answer", creditsUsed: 0 });

    await Promise.all([repository.recordAnswer(unanswered), repository.recordAnswer(unanswered)]);

    expect(await dayOf(site.siteId)).toEqual({ questions: 1, answered: 0, noAnswer: 1, creditsUsed: 0 });
  });

  it("deletes only the settlement keys from before the cutoff", async () => {
    // Dates long ago, so that no key of another test is older than the cutoff.
    const old = crypto.randomUUID();
    const recent = crypto.randomUUID();
    answerIds.push(old, recent);
    await db.insert(settlements).values([
      { answerId: old, createdAt: new Date("2000-01-01T00:00:00Z") },
      { answerId: recent, createdAt: new Date("2000-01-03T00:00:00Z") },
    ]);

    expect(await repository.deleteSettlementsBefore(new Date("2000-01-02T00:00:00Z"))).toBe(1);

    const left = await db.select({ answerId: settlements.answerId }).from(settlements).where(inArray(settlements.answerId, [old, recent]));
    expect(left).toEqual([{ answerId: recent }]);
  });
});
