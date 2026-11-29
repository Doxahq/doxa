import { createDb, schema, type DbEnv, type DoxaDb } from "@doxahq/db";
import { and, eq, gte, lt, sql } from "drizzle-orm";

import { capReached, type DocsChatCapInput, type DocsChatCapReason } from "../services/docs-chat/caps";

const sites = schema.docsSites;
const versions = schema.docsVersions;
const projects = schema.projects;
const usage = schema.docsChatUsageDaily;
const settlements = schema.docsChatUsageSettlements;
const settings = schema.docsChatSettings;

/** A site's live version, as the docs chat reads it. */
export interface DocsChatLiveSite {
  siteId: string;
  projectId: string;
  projectName: string;
  versionId: string;
  artifactPrefix: string;
  /** Null while no chat index is ready. */
  chatIndexKey: string | null;
}

/** How one answer ended, for the daily counters. */
export type DocsChatUsageOutcome = "answered" | "no_answer" | "fallback" | "failed";

export interface DocsChatUsageRecord {
  /** The id of the answer. A second write with the same id changes nothing. */
  answerId: string;
  /** The UTC day, `YYYY-MM-DD`: the day of the reservation, when there was one. */
  day: string;
  siteId: string;
  projectId: string;
  outcome: DocsChatUsageOutcome;
  /** The answer's price when it counts against the caps, else 0. */
  creditsUsed: number;
  /** Credits reserved at admission for this answer, already in `credits_used`. */
  reservedCredits: number;
}

export interface DocsChatReservation {
  day: string;
  /** The first day of the UTC month. */
  monthStart: string;
  siteId: string;
  projectId: string;
  price: number;
  dailyCap: number | null;
  monthlyCap: number;
  dailyRunCap: number;
}

export interface DocsChatUsageDay {
  day: string;
  questions: number;
  answered: number;
  noAnswer: number;
  fallback: number;
  failed: number;
  creditsUsed: number;
}

const OUTCOME_COLUMNS = {
  answered: "answered",
  no_answer: "noAnswer",
  fallback: "fallback",
  failed: "failed",
} as const satisfies Record<DocsChatUsageOutcome, keyof typeof usage.$inferInsert>;

/**
 * The site lookup, the usage counters and the money settings of the docs
 * chat. The site comes only from the dispatcher's resolution, never from a
 * reader's request.
 */
export class DocsChatRepository {
  private connection?: DoxaDb;

  constructor(private readonly env: DbEnv) {}

  private get db(): DoxaDb {
    this.connection ??= createDb(this.env);
    return this.connection;
  }

  async findLiveSite(siteId: string): Promise<DocsChatLiveSite | null> {
    const [row] = await this.db
      .select({
        siteId: sites.id,
        projectId: sites.projectId,
        projectName: projects.name,
        versionId: versions.id,
        artifactPrefix: versions.artifactPrefix,
        chatIndexKey: sites.chatIndexKey,
      })
      .from(sites)
      .innerJoin(versions, eq(versions.id, sites.publishedVersionId))
      .innerJoin(projects, eq(projects.id, sites.projectId))
      .where(eq(sites.id, siteId))
      .limit(1);
    return row ?? null;
  }

  /**
   * Checks both caps and reserves one answer's price, atomically. Questions
   * that arrive together wait on one lock for each project, so together they
   * can never pass a cap. `recordAnswer` later settles the difference.
   */
  async reserveAnswerCredits(reservation: DocsChatReservation): Promise<DocsChatCapReason | "reserved"> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`docs_chat:${reservation.projectId}`}, 0))`);
      const [site] = await tx
        .select({ credits: usage.creditsUsed, runs: usage.modelRuns })
        .from(usage)
        .where(and(eq(usage.siteId, reservation.siteId), eq(usage.day, reservation.day)));
      const [month] = await tx
        .select({ credits: sql<string>`coalesce(sum(${usage.creditsUsed}), 0)` })
        .from(usage)
        .where(and(eq(usage.projectId, reservation.projectId), gte(usage.day, reservation.monthStart)));
      const caps: DocsChatCapInput = {
        price: reservation.price,
        siteToday: site?.credits ?? 0,
        siteRunsToday: site?.runs ?? 0,
        projectMonth: Number(month?.credits ?? 0),
        dailyCap: reservation.dailyCap,
        monthlyCap: reservation.monthlyCap,
        dailyRunCap: reservation.dailyRunCap,
      };
      const reached = capReached(caps);
      if (reached) return reached;
      await tx
        .insert(usage)
        .values({ day: reservation.day, siteId: reservation.siteId, projectId: reservation.projectId, creditsUsed: reservation.price, modelRuns: 1 })
        .onConflictDoUpdate({
          target: [usage.day, usage.siteId],
          set: {
            creditsUsed: sql`${usage.creditsUsed} + ${reservation.price}`,
            modelRuns: sql`${usage.modelRuns} + 1`,
            updatedAt: sql`now()`,
          },
        });
      return "reserved";
    });
  }

  /** Gives back a reservation whose answer never ran, for example after a plan refusal. */
  async releaseAnswerCredits(input: { day: string; siteId: string; credits: number }): Promise<void> {
    await this.db
      .update(usage)
      .set({ creditsUsed: sql`greatest(${usage.creditsUsed} - ${input.credits}, 0)`, updatedAt: sql`now()` })
      .where(and(eq(usage.day, input.day), eq(usage.siteId, input.siteId)));
  }

  /**
   * One answer, added to its day: the counters, and the difference between
   * its price and what was reserved for it. Idempotent by `answerId`: the
   * answer's settlement key and its counts commit together, so a new try of
   * a write that already committed changes nothing. A second write of the
   * same answer waits on the key until the first one ends.
   */
  async recordAnswer(record: DocsChatUsageRecord): Promise<void> {
    const column = OUTCOME_COLUMNS[record.outcome];
    const delta = record.creditsUsed - record.reservedCredits;
    await this.db.transaction(async (tx) => {
      const [settled] = await tx
        .insert(settlements)
        .values({ answerId: record.answerId })
        .onConflictDoNothing({ target: settlements.answerId })
        .returning({ answerId: settlements.answerId });
      if (!settled) return;
      await tx
        .insert(usage)
        .values({
          day: record.day,
          siteId: record.siteId,
          projectId: record.projectId,
          questions: 1,
          [column]: 1,
          creditsUsed: Math.max(delta, 0),
        })
        .onConflictDoUpdate({
          target: [usage.day, usage.siteId],
          set: {
            questions: sql`${usage.questions} + 1`,
            [column]: sql`${usage[column]} + 1`,
            creditsUsed: sql`greatest(${usage.creditsUsed} + ${delta}, 0)`,
            updatedAt: sql`now()`,
          },
        });
    });
  }

  /** Deletes the settlement keys made before `cutoff`. Returns how many it deleted. */
  async deleteSettlementsBefore(cutoff: Date): Promise<number> {
    const deleted = await this.db
      .delete(settlements)
      .where(lt(settlements.createdAt, cutoff))
      .returning({ answerId: settlements.answerId });
    return deleted.length;
  }

  /** Daily usage of a project's sites, newest day first. */
  async listProjectUsage(projectId: string, firstDay: string): Promise<DocsChatUsageDay[]> {
    return this.db
      .select({
        day: usage.day,
        questions: sql<number>`sum(${usage.questions})::int`,
        answered: sql<number>`sum(${usage.answered})::int`,
        noAnswer: sql<number>`sum(${usage.noAnswer})::int`,
        fallback: sql<number>`sum(${usage.fallback})::int`,
        failed: sql<number>`sum(${usage.failed})::int`,
        creditsUsed: sql<number>`sum(${usage.creditsUsed})::int`,
      })
      .from(usage)
      .where(and(eq(usage.projectId, projectId), gte(usage.day, firstDay)))
      .groupBy(usage.day)
      .orderBy(sql`${usage.day} desc`);
  }

  /** The project's monthly cap, or null for the default. */
  async monthlyCreditCap(projectId: string): Promise<number | null> {
    const [row] = await this.db
      .select({ cap: settings.monthlyCreditCap })
      .from(settings)
      .where(eq(settings.projectId, projectId))
      .limit(1);
    return row?.cap ?? null;
  }

  async saveMonthlyCreditCap(projectId: string, cap: number, userId: string): Promise<void> {
    await this.db
      .insert(settings)
      .values({ projectId, monthlyCreditCap: cap, updatedByUserId: userId })
      .onConflictDoUpdate({
        target: settings.projectId,
        set: { monthlyCreditCap: cap, updatedByUserId: userId, updatedAt: sql`now()` },
      });
  }
}
