import { createDb, schema, type DbEnv, type DoxaDb } from "@doxahq/db";
import { and, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import type { DocsChatUsageOutcome } from "./docs-chat";

const conversations = schema.docsChatConversations;
const messages = schema.docsChatMessages;

export interface DocsChatLogEntry {
  /** The id of the answer, kept as the message id. A second write with the same id changes nothing. */
  id: string;
  siteId: string;
  projectId: string;
  versionId: string;
  /** The id that the docs page made. Absent: each question is its own conversation. */
  clientConversationId: string | null;
  visitorHash: string;
  question: string;
  answer: string;
  outcome: DocsChatUsageOutcome;
  scope: string | null;
  fallbackReason: string | null;
  citations: { title: string; href: string }[];
  pageHref: string | null;
  creditsCharged: number;
  modelCostUsd: number;
  latencyMs: number;
}

export interface DocsChatLoggedQuestion {
  id: string;
  question: string;
  answer: string | null;
  outcome: DocsChatUsageOutcome;
  scope: string | null;
  fallbackReason: string | null;
  citations: { title: string; href: string }[];
  pageHref: string | null;
  creditsCharged: number;
  feedback: number | null;
  createdAt: Date;
}

/** One question that the docs did not answer, grouped by its text. */
export interface DocsChatGap {
  question: string;
  count: number;
  lastAskedAt: Date;
}

/**
 * The questions readers asked and the answers they got. The owner reads them
 * on the project's AI assistant page. Rows are deleted after the retention period.
 */
export class DocsChatLogRepository {
  private connection?: DoxaDb;

  constructor(private readonly env: DbEnv) {}

  private get db(): DoxaDb {
    this.connection ??= createDb(this.env);
    return this.connection;
  }

  /**
   * Stores one question and its answer, as the message `entry.id`. Idempotent:
   * a new try of a write that already committed finds the message and adds
   * nothing. A question without a conversation id gets a conversation key
   * made from the message id, so a new try finds that conversation too.
   */
  async log(entry: DocsChatLogEntry): Promise<void> {
    await this.db.transaction(async (tx) => {
      const clientId = entry.clientConversationId ?? `single-${entry.id}`;
      const [conversation] = await tx
        .insert(conversations)
        .values({
          siteId: entry.siteId,
          projectId: entry.projectId,
          clientConversationId: clientId,
          visitorHash: entry.visitorHash,
        })
        .onConflictDoUpdate({
          target: [conversations.siteId, conversations.clientConversationId, conversations.visitorHash],
          set: { lastMessageAt: sql`now()` },
        })
        .returning({ id: conversations.id });
      await tx
        .insert(messages)
        .values({
          id: entry.id,
          conversationId: conversation!.id,
          siteId: entry.siteId,
          projectId: entry.projectId,
          versionId: entry.versionId,
          question: entry.question,
          answer: entry.answer,
          outcome: entry.outcome,
          scope: entry.scope,
          fallbackReason: entry.fallbackReason,
          citations: entry.citations,
          pageHref: entry.pageHref,
          creditsCharged: entry.creditsCharged,
          modelCostUsd: entry.modelCostUsd.toFixed(6),
          latencyMs: entry.latencyMs,
        })
        .onConflictDoNothing({ target: messages.id });
    });
  }

  /**
   * The newest questions of a project, optionally only one kind of outcome.
   * Pages are keyset pages on (`created_at`, `id`): `before` is the id of the
   * last question of the previous page. The database compares the times at
   * their full precision (a JavaScript date has only milliseconds), so no
   * question is skipped or shown twice, also when several share one time.
   * A cursor of another project, or one that the purge deleted, gives an
   * empty page.
   */
  async listQuestions(input: {
    projectId: string;
    outcomes?: readonly DocsChatUsageOutcome[];
    before?: string;
    limit: number;
  }): Promise<DocsChatLoggedQuestion[]> {
    const rows = await this.db
      .select({
        id: messages.id,
        question: messages.question,
        answer: messages.answer,
        outcome: messages.outcome,
        scope: messages.scope,
        fallbackReason: messages.fallbackReason,
        citations: messages.citations,
        pageHref: messages.pageHref,
        creditsCharged: messages.creditsCharged,
        feedback: messages.feedback,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .where(
        and(
          eq(messages.projectId, input.projectId),
          input.outcomes?.length ? inArray(messages.outcome, [...input.outcomes]) : undefined,
          input.before ? sql`(${messages.createdAt}, ${messages.id}) < (${this.cursorOf(input.projectId, input.before)})` : undefined,
        ),
      )
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .limit(input.limit);
    return rows;
  }

  /** The (`created_at`, `id`) key of one question of the project, as a subquery. */
  private cursorOf(projectId: string, messageId: string) {
    const cursor = alias(messages, "cursor");
    return this.db
      .select({ createdAt: cursor.createdAt, id: cursor.id })
      .from(cursor)
      .where(and(eq(cursor.id, messageId), eq(cursor.projectId, projectId)));
  }

  /**
   * Questions the docs did not answer since a date, grouped by their text
   * (case and spaces ignored), most asked first. They are the content gaps.
   */
  async listGaps(projectId: string, since: Date, limit: number): Promise<DocsChatGap[]> {
    const normalized = sql<string>`lower(regexp_replace(trim(${messages.question}), '\\s+', ' ', 'g'))`;
    const rows = await this.db
      .select({
        question: sql<string>`min(${messages.question})`,
        count: sql<number>`count(*)::int`,
        lastAskedAt: sql<Date>`max(${messages.createdAt})`,
      })
      .from(messages)
      .where(
        and(
          eq(messages.projectId, projectId),
          eq(messages.outcome, "no_answer"),
          gte(messages.createdAt, since),
        ),
      )
      .groupBy(normalized)
      .orderBy(sql`count(*) desc`, sql`max(${messages.createdAt}) desc`)
      .limit(limit);
    return rows.map((row) => ({ ...row, lastAskedAt: new Date(row.lastAskedAt) }));
  }

  /**
   * Deletes questions older than the retention period, one batch, by their
   * own date: a long conversation cannot keep old questions. Then deletes
   * the conversations that have no question left. Returns the questions deleted.
   */
  async deleteOlderThan(cutoff: Date, batchSize = 1_000): Promise<number> {
    const oldMessages = this.db
      .select({ id: messages.id })
      .from(messages)
      .where(lt(messages.createdAt, cutoff))
      .limit(batchSize);
    const deleted = await this.db
      .delete(messages)
      .where(inArray(messages.id, oldMessages))
      .returning({ id: messages.id });
    await this.db
      .delete(conversations)
      .where(
        and(
          lt(conversations.lastMessageAt, cutoff),
          sql`not exists (select 1 from ${messages} where ${messages.conversationId} = ${conversations.id})`,
        ),
      );
    return deleted.length;
  }
}
