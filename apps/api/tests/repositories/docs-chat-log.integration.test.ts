import { createDb, schema } from "@doxahq/db";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { DocsChatLogRepository, type DocsChatLogEntry } from "../../src/repositories/docs-chat-log";

/**
 * The question log on a real Postgres, because the point is how Postgres
 * compares times and resolves conflicts. To run it, migrate an empty
 * database and set DOCS_CHAT_TEST_DATABASE_URL. It deletes every project in
 * that database, so never point it at a database you need.
 */
const databaseUrl = process.env.DOCS_CHAT_TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)("docs chat question log", () => {
  // Vitest runs this body for a skipped suite too. The client connects only on
  // its first query, so a placeholder address is safe without a test database.
  const env = { DATABASE_URL: databaseUrl ?? "postgresql://not-set.invalid/skipped" } as never;
  const db = createDb(env);
  const repository = new DocsChatLogRepository(env);

  const clearTestData = async () => {
    await db.execute(sql`delete from projects`);
  };

  /** A project with one site and one conversation. */
  async function newProject(): Promise<{ projectId: string; conversationId: string; siteId: string }> {
    const userId = crypto.randomUUID();
    const projectId = crypto.randomUUID();
    const siteId = crypto.randomUUID();
    await db.insert(schema.user).values({ id: userId, name: "Test", email: `${userId}@example.com`, emailVerified: true });
    await db.insert(schema.projects).values({ id: projectId, userId, name: "Test", slug: `test-${projectId}` } as never);
    await db.insert(schema.docsSites).values({ id: siteId, projectId, slug: `test-${siteId}` });
    const [conversation] = await db
      .insert(schema.docsChatConversations)
      .values({ siteId, projectId, clientConversationId: "c1", visitorHash: "v1" })
      .returning({ id: schema.docsChatConversations.id });
    return { projectId, siteId, conversationId: conversation!.id };
  }

  /** One question at an exact time, given with microseconds. */
  async function ask(project: { projectId: string; siteId: string; conversationId: string }, question: string, at: string): Promise<string> {
    const [message] = await db
      .insert(schema.docsChatMessages)
      .values({
        conversationId: project.conversationId,
        siteId: project.siteId,
        projectId: project.projectId,
        versionId: crypto.randomUUID(),
        question,
        outcome: "answered",
        createdAt: sql`${at}::timestamptz`,
      })
      .returning({ id: schema.docsChatMessages.id });
    return message!.id;
  }

  /** Every page of 2 questions, as the AI assistant page loads them. */
  async function allPages(projectId: string): Promise<string[][]> {
    const pages: string[][] = [];
    let before: string | undefined;
    for (;;) {
      const page = await repository.listQuestions({ projectId, limit: 2, ...(before ? { before } : {}) });
      if (page.length === 0) return pages;
      pages.push(page.map((item) => item.question));
      before = page.at(-1)!.id;
    }
  }

  beforeEach(clearTestData);
  afterAll(clearTestData);

  it("shows every question once, also when questions share a time or a millisecond", async () => {
    const project = await newProject();
    await ask(project, "oldest", "2026-11-29T10:00:00.000000Z");
    // The same millisecond, other microseconds: a JavaScript date cannot tell them apart.
    await ask(project, "same ms, earlier", "2026-11-29T10:00:01.123400Z");
    await ask(project, "same ms, later", "2026-11-29T10:00:01.123456Z");
    // The exact same time three times: only the id orders them.
    const tied = await Promise.all(
      ["tie a", "tie b", "tie c"].map(async (question) => ({ question, id: await ask(project, question, "2026-11-29T10:00:02.000000Z") })),
    );
    // Newest first, then the higher id first. Lower-case hex sorts as Postgres sorts a uuid.
    const tiedOrder = [...tied].sort((a, b) => (a.id < b.id ? 1 : -1)).map((item) => item.question);

    const pages = await allPages(project.projectId);

    expect(pages.flat()).toEqual([...tiedOrder, "same ms, later", "same ms, earlier", "oldest"]);
    expect(pages.map((page) => page.length)).toEqual([2, 2, 2]);
  });

  // A new try after a lost database reply runs the same write again.
  it("stores a question once when its write runs twice", async () => {
    const project = await newProject();
    const entry: DocsChatLogEntry = {
      id: crypto.randomUUID(),
      siteId: project.siteId,
      projectId: project.projectId,
      versionId: crypto.randomUUID(),
      clientConversationId: null,
      visitorHash: "v2",
      question: "asked once",
      answer: "Use Node 24.",
      outcome: "answered",
      scope: "supported",
      fallbackReason: null,
      citations: [],
      pageHref: null,
      creditsCharged: 5,
      modelCostUsd: 0.001,
      latencyMs: 900,
    };

    await repository.log(entry);
    await repository.log(entry);

    const stored = await db
      .select({ id: schema.docsChatMessages.id, conversationId: schema.docsChatMessages.conversationId })
      .from(schema.docsChatMessages)
      .where(eq(schema.docsChatMessages.question, "asked once"));
    const conversations = await db
      .select({ id: schema.docsChatConversations.id })
      .from(schema.docsChatConversations)
      .where(eq(schema.docsChatConversations.clientConversationId, `single-${entry.id}`));
    expect(stored).toEqual([{ id: entry.id, conversationId: conversations[0]!.id }]);
    expect(conversations).toHaveLength(1);
  });

  // SECURITY: a cursor names one question, and only a question of this project counts.
  it("gives an empty page for a cursor of another project", async () => {
    const mine = await newProject();
    const other = await newProject();
    await ask(mine, "mine", "2026-11-29T10:00:00Z");
    const foreign = await ask(other, "theirs", "2026-11-29T11:00:00Z");

    expect(await repository.listQuestions({ projectId: mine.projectId, limit: 10, before: foreign })).toEqual([]);
  });
});
