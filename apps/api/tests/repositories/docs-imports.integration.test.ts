import type { ConvertedSite } from "@doxahq/docs-import/types";
import { DOCS_IMPORT_LIMITS, DOCS_IMPORT_PREVIEW_OWNER_ID } from "@doxahq/contracts/docs-import";
import { createDb, createSharedPgPoolProvider, schema, usePgPoolProvider } from "@doxahq/db";
import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocsRepository } from "../../src/repositories/docs";
import { DocsImportsRepository } from "../../src/repositories/docs-imports";
import { DoxabotSettingsRepository } from "../../src/repositories/doxabot-settings";
import { DocsImportError } from "../../src/services/docs-import/errors";
import { runDocsImportMaintenance } from "../../src/services/docs-import/import-maintenance";
import { ImportPreviewsService } from "../../src/services/docs-import/import-previews";
import { ProjectImportsService } from "../../src/services/docs-import/project-imports";
import { readLiveSite } from "../../src/services/docs-import/live-site";
import { writeImportVersion } from "../../src/services/docs-import/version-files";
import { GenerationStartService } from "../../src/services/generation-start";
import { fetchSiteReader } from "../support/fetch-site-reader";
import { createMemoryR2Bucket } from "../support/memory-r2-bucket";
import { githubTar, streamOf, TEST_COMMIT } from "../support/tar-archive";

/**
 * Docs imports on a real Postgres: who gets a preview, who may keep it, and
 * what survives a failure are SQL rules. To run it, migrate an empty database
 * and set DOCS_IMPORT_TEST_DATABASE_URL. It deletes every project and import in
 * that database, so never point it at a database you need.
 */
const databaseUrl = process.env.DOCS_IMPORT_TEST_DATABASE_URL;

vi.mock("cloudflare:workers", () => ({ WorkerEntrypoint: class {}, DurableObject: class {} }));
const github = vi.hoisted(() => ({ archive: null as null | (() => Promise<unknown>) }));
vi.mock("../../src/services/docs-import/repository-source", () => ({
  repositoryArchiveSource: () => () => github.archive?.(),
}));
// The site readers have their own tests in packages/docs-import: here the read itself is a fixed answer.
const liveSite = vi.hoisted(() => ({ read: null as null | ((input: { startUrl: string }) => Promise<unknown>), calls: 0 }));
vi.mock("../../src/services/docs-import/site-source", () => ({
  readSiteSource: async (input: { startUrl: string }) => {
    liveSite.calls += 1;
    return liveSite.read!(input);
  },
}));

const EMPTY = { count: 0, items: [] };

function converted(pages: Record<string, string>, oldUrls = Object.keys(pages)): ConvertedSite {
  return {
    tool: "gitbook",
    sections: [{ slug: "default", label: "Docs", nodes: Object.keys(pages).map((href) => ({ title: `Page ${href}`, href })) }],
    pages: Object.entries(pages).map(([href, content]) => ({
      title: `Page ${href}`,
      href,
      sourcePath: `docs${href}.md`,
      content,
    })),
    images: [],
    redirects: [{ from: "/moved", to: "/" }],
    branding: { name: "Acme", primaryColor: "#0a7bff" },
    oldUrls,
    report: {
      tool: "gitbook",
      docsPath: "docs",
      pageCount: 0,
      imageCount: 0,
      redirectCount: 0,
      pagesToCheck: EMPTY,
      brokenLinks: EMPTY,
      missingImages: EMPTY,
      skipped: EMPTY,
    },
  };
}

describe.skipIf(!databaseUrl)("docs imports", () => {
  // As on the Node origin: one pool for all repositories.
  const pools = createSharedPgPoolProvider({ max: 10 });
  const previousPools = usePgPoolProvider(pools);
  const storage = createMemoryR2Bucket();
  const convert = vi.fn();
  const env = {
    DATABASE_URL: databaseUrl ?? "postgresql://not-set.invalid/skipped",
    DOCS_BASE_DOMAIN: "doxa.page",
    DOCS_BUCKET: storage.bucket,
    DOCS_IMPORT_CONVERTER: { convert },
    DOXABOT_ENABLED: "true",
    SITE_READER: fetchSiteReader(),
  } as never;
  const db = createDb(env);
  const imports = new DocsImportsRepository(env);
  const work: Promise<unknown>[] = [];
  const deps = { defer: (promise: Promise<unknown>) => void work.push(promise) };
  const projectImports = new ProjectImportsService(env, deps);
  const previews = new ImportPreviewsService(env, deps);
  let userId: string;

  const settled = async () => {
    while (work.length > 0) await work.shift();
  };
  const site = (pages: Record<string, string>, commit = TEST_COMMIT, oldUrls?: string[]) => {
    github.archive = async () => ({ stream: streamOf(githubTar({ "docs/a.md": "x" }, commit)), close: () => undefined });
    convert.mockImplementation(async () => ({ ok: true, site: converted(pages, oldUrls) }));
  };
  const addUser = async () => {
    const id = crypto.randomUUID();
    await db.insert(schema.user).values({ id, name: "Test", email: `${id}@example.com`, emailVerified: true });
    return id;
  };
  const installApp = async (owner: string, fullName = "Acme/Docs") => {
    const [installation] = await db
      .insert(schema.githubInstallations)
      .values({ userId: owner, installationId: crypto.randomUUID(), accountLogin: "acme", accountType: "User" } as never)
      .returning();
    const [repository] = await db
      .insert(schema.githubRepositories)
      .values({
        installationId: installation!.id,
        githubRepoId: crypto.randomUUID(),
        owner: "Acme",
        name: "Docs",
        fullName,
        defaultBranch: "main",
        isPrivate: false,
      } as never)
      .returning();
    return repository!;
  };
  const start = () => projectImports.start({ userId, team: null, link: "acme/docs", entryPoint: "dashboard" });
  const startPreview = (clientIpKey = "1.1.1.1") => previews.start({ repository: "https://github.com/acme/docs", clientIpKey });
  const code = (error: unknown) => (error instanceof DocsImportError ? error.code : error);
  const clear = async () => {
    await db.execute(sql`delete from docs_imports`);
    await db.execute(sql`delete from projects`);
  };
  const livePages = async (projectId: string) =>
    Object.fromEntries((await readLiveSite(env, { id: projectId, name: "Docs" })).content.pages.map((page) => [page.href, page.content]));

  beforeEach(async () => {
    await clear();
    work.length = 0;
    convert.mockClear();
    userId = await addUser();
    site({ "/": "Home", "/guide": "Guide" });
  });
  afterAll(async () => {
    await clear();
    usePgPoolProvider(previousPools);
    await pools.close();
  });

  it("creates a project at once and publishes it when the import is ready", async () => {
    await installApp(userId);
    const started = await start();
    expect(started).toMatchObject({ kind: "project", status: "queued", repository: "acme/docs", siteUrl: null, projectId: expect.any(String) });
    await settled();

    const projectId = started.projectId!;
    const state = await projectImports.read(projectId);
    expect(state.import).toMatchObject({ status: "ready", commit: TEST_COMMIT, error: null, expiresAt: null });
    expect(state.import?.report).toMatchObject({ pageCount: 2, redirectCount: 1 });
    expect(state.import?.urlCheck).toMatchObject({ total: 2, missingCount: 0 });
    expect(state.import?.siteUrl).toContain("doxa.page");
    expect(state.domainLocked).toBe(false);
    expect(await livePages(projectId)).toEqual({ "/": "Home", "/guide": "Guide" });

    const [row] = await db
      .select({ hidden: schema.docsSites.hiddenFromSearchEngines, kind: schema.docsPublications.kind, actor: schema.docsPublications.actorUserId })
      .from(schema.docsSites)
      .innerJoin(schema.docsPublications, eq(schema.docsPublications.siteId, schema.docsSites.id))
      .where(eq(schema.docsSites.projectId, projectId));
    expect(row).toEqual({ hidden: true, kind: "import", actor: userId });
  });

  it("needs the GitHub App of the same person", async () => {
    await installApp(await addUser());
    expect(code(await start().catch((error: unknown) => error))).toBe("repository_app_required");
    expect(await db.select().from(schema.projects)).toEqual([]);
  });

  it("a failed import deletes its project and stays readable for its person only", async () => {
    await installApp(userId);
    convert.mockResolvedValue({ ok: false, code: "docs_not_found", message: "Nothing here." });
    const started = await start();
    await settled();
    expect(await db.select().from(schema.projects)).toEqual([]);
    await expect(imports.findForUser({ id: started.id, userId })).resolves.toMatchObject({
      status: "failed",
      projectId: null,
      errorCode: "docs_not_found",
      errorMessage: "Nothing here.",
    });
    await expect(imports.findForUser({ id: started.id, userId: await addUser() })).resolves.toBeNull();
  });

  it("never stores the text of an unknown error", async () => {
    await installApp(userId);
    vi.spyOn(console, "error").mockImplementationOnce(() => undefined);
    convert.mockRejectedValue(new Error("ENOENT /srv/secret"));
    const started = await start();
    await settled();
    const row = await imports.findForUser({ id: started.id, userId });
    expect(row?.errorCode).toBe("import_failed");
    expect(row?.errorMessage).not.toContain("secret");
  });

  it("visitors of one commit share a preview, and only its version address shows it", async () => {
    const [first, second] = await Promise.all([startPreview("1.1.1.1"), startPreview("2.2.2.2")]);
    await settled();
    const third = await startPreview("3.3.3.3");
    await settled();

    expect(convert).toHaveBeenCalledTimes(1);
    const states = await Promise.all([first, second, third].map(({ token }) => previews.read(token)));
    expect(new Set(states.map((state) => state?.siteUrl)).size).toBe(1);
    expect(states[0]).toMatchObject({ kind: "preview", status: "ready", projectId: null });
    expect(states[0]?.siteUrl).toMatch(/import-[0-9a-f]{20}--[0-9a-f]{12}\.doxa\.page/);
    expect(new Set([first.token, second.token, third.token]).size).toBe(3);

    const [project] = await db.select().from(schema.projects);
    expect(project?.userId).toBe(DOCS_IMPORT_PREVIEW_OWNER_ID);
    await expect(new DocsRepository(env).resolveByProjectId(project!.id)).resolves.toBeNull();
    const [stored] = await db.select().from(schema.docsImports);
    expect(JSON.stringify(stored)).not.toContain(first.token);
    await expect(previews.read("x".repeat(43))).resolves.toBeNull();
  });

  it("limits previews by client and for everybody", async () => {
    github.archive = async () => Promise.reject(new DocsImportError("repository_not_found"));
    const { previewsPerHour, previewsPerHourTotal } = DOCS_IMPORT_LIMITS;
    const many = await Promise.allSettled(Array.from({ length: previewsPerHour + 3 }, () => startPreview()));
    expect(many.filter(({ status }) => status === "fulfilled")).toHaveLength(previewsPerHour);
    await settled();
    await db.insert(schema.docsImports).values(
      Array.from({ length: previewsPerHourTotal }, (_, index) => ({
        kind: "preview" as const,
        status: "failed" as const,
        sourceRepository: "a/b",
        previewTokenHash: `hash-${index}`,
      })),
    );
    expect(code(await startPreview("9.9.9.9").catch((error: unknown) => error))).toBe("preview_limit_reached");
  });

  it("one of two people keeps a shared preview, and the other link ends", async () => {
    const other = await addUser();
    const [mine, theirs] = await Promise.all([startPreview("1.1.1.1"), startPreview("2.2.2.2")]);
    await settled();
    expect(code(await previews.claim({ token: mine.token, userId, team: null }).catch((error: unknown) => error))).toBe(
      "repository_app_required",
    );
    await installApp(userId);
    await installApp(other);

    const claims = await Promise.allSettled([
      previews.claim({ token: mine.token, userId, team: null, name: "Acme Docs" }),
      previews.claim({ token: theirs.token, userId: other, team: null }),
    ]);
    const won = claims.filter((claim) => claim.status === "fulfilled");
    expect(won).toHaveLength(1);
    const claimed = won[0]!.value!;
    expect(claimed).toMatchObject({ kind: "project", status: "ready", expiresAt: null, projectId: expect.any(String) });
    const lost = claims.find((claim) => claim.status === "rejected");
    expect(["import_expired", "import_already_claimed"]).toContain(lost && code(lost.reason));

    const winner = claims[0]?.status === "fulfilled" ? { token: mine.token, userId } : { token: theirs.token, userId: other };
    const loserToken = winner.token === mine.token ? theirs.token : mine.token;
    expect(code(await previews.read(winner.token).catch((error: unknown) => error))).toBe("import_already_claimed");
    expect(code(await previews.read(loserToken).catch((error: unknown) => error))).toBe("import_expired");
    const [project] = await db.select().from(schema.projects);
    expect(project?.userId).toBe(winner.userId);
    expect(project?.slug).not.toContain("import-");
    expect(await livePages(project!.id)).toEqual({ "/": "Home", "/guide": "Guide" });
    // A new visitor gets a new preview, never the kept project.
    await startPreview("4.4.4.4");
    await settled();
    expect(convert).toHaveBeenCalledTimes(2);
  });

  it("syncs the newest commit, keeps edited pages, and reports nothing to do", async () => {
    await installApp(userId);
    const { projectId } = await start();
    await settled();
    const id = projectId!;

    await projectImports.sync({ projectId: id, userId });
    expect(code(await projectImports.sync({ projectId: id, userId }).catch((error: unknown) => error))).toBe("import_in_progress");
    await settled();
    expect((await projectImports.read(id)).latestSync).toMatchObject({
      status: "ready",
      report: { changes: { added: 0, updated: 0, removed: 0 } },
    });
    expect(await db.select().from(schema.docsPublications)).toHaveLength(1);

    // An edit in Doxa, published as a new version.
    const live = await readLiveSite(env, { id, name: "Docs" });
    const edited = await writeImportVersion(
      env,
      { projectId: id, siteId: live.siteId, slug: live.slug, name: "Docs" },
      {
        ...live.content,
        pages: live.content.pages.map((page) => (page.href === "/guide" ? { ...page, content: "Edited" } : page)),
        assets: [],
      },
      null,
    );
    await new DocsRepository(env).publishWrittenVersion({
      ...edited,
      expectedPublishedVersionId: live.versionId,
      kind: "editor",
      reason: "editor_publication",
      actorUserId: userId,
      summary: {},
    });

    site({ "/": "Home two", "/guide": "Guide two", "/new": "New" }, "b".repeat(40), ["/new", "/gone"]);
    await projectImports.sync({ projectId: id, userId });
    await settled();
    expect(await livePages(id)).toEqual({ "/": "Home two", "/guide": "Edited", "/new": "New" });
    const state = await projectImports.read(id);
    expect(state.latestSync).toMatchObject({
      status: "ready",
      commit: "b".repeat(40),
      report: { changes: { added: 1, updated: 1, removed: 0 }, keptPages: { count: 1 } },
    });
    // The URLs of the first import are still checked.
    expect(state.import?.urlCheck).toMatchObject({ total: 4, missingCount: 1 });
    expect(state.domainLocked).toBe(true);

    await projectImports.acceptMissingUrls(id);
    expect((await projectImports.read(id)).domainLocked).toBe(false);
    await expect(
      projectImports.checkUrls({ projectId: id, userId, urls: ["https://docs.acme.com/also-gone", "/moved"] }),
    ).resolves.toMatchObject({ total: 6, missingCount: 2 });
    expect((await projectImports.read(id)).domainLocked).toBe(true);
  });

  describe("with the live docs", () => {
    // A Mintlify page: the data template names the tool, and the content area is what the comparison reads.
    const page = (title: string, text: string) =>
      `<template data-mint="manifest">{"page":{"pageMetadata":{"title":"${title}","href":"/guide"}},"nav":{"pages":[{"title":"Home","href":"/"},{"title":"Guide","href":"/guide"}]}}</template>` +
      `<template id="mint-config" data-mint="config">{"docsConfig":{"name":"Acme Docs"}}</template>` +
      `<div id="content-area"><h1>${title}</h1><p>${text}</p></div>`;
    const live: Record<string, string> = {
      "https://acme.com/docs": page("Page /", "Home"),
      "https://acme.com/docs/guide": page("Page /guide", "Another guide"),
    };
    const fetched = vi.fn(async (url: string) => (url in live ? new Response(live[url]) : new Response("", { status: 404 })));
    const mdx = (title: string, text: string) => `---\ntitle: ${title}\n---\n\n${text}`;
    const snapshot = (commit = "a".repeat(64), skipped: unknown[] = []) => ({
      commit,
      files: { "docs.json": "{}", "index.mdx": "Home", "guide.mdx": "Guide" },
      images: new Map(),
      otherFiles: [],
      pageHrefs: { "index.mdx": "/", "guide.mdx": "/guide" },
      skipped,
    });
    beforeEach(() => {
      fetched.mockClear();
      vi.stubGlobal("fetch", fetched);
      site({ "/": mdx("Page /", "Home"), "/guide": mdx("Page /guide", "Guide") });
      liveSite.calls = 0;
      liveSite.read = async () => snapshot();
      github.archive = async () => Promise.reject(new Error("A site import must not read GitHub."));
    });
    afterEach(() => {
      vi.unstubAllGlobals();
    });
    const compared = { status: "ready", matched: 1, different: 1, unreadable: 0 };
    const link = "acme.com/docs/guide";
    const startSite = (confirmOwnership?: boolean) =>
      projectImports.start({ userId, team: null, link, entryPoint: "dashboard", ...(confirmOwnership ? { confirmOwnership } : {}) });

    it("imports the live site with no GitHub step, and compares once for all its visitors", async () => {
      const [first, second] = await Promise.all([
        previews.start({ repository: link, clientIpKey: "1.1.1.1" }),
        previews.start({ repository: link, clientIpKey: "2.2.2.2" }),
      ]);
      expect(first.import).toMatchObject({
        sourceKind: "site",
        repository: "acme.com/docs/guide",
        sourceSiteUrl: "https://acme.com/docs/guide",
        comparison: null,
      });
      await settled();
      for (const { token } of [first, second]) {
        await expect(previews.read(token)).resolves.toMatchObject({ status: "ready", commit: "a".repeat(64), comparison: compared });
      }
      // Both visitors share the one conversion of this snapshot.
      expect(convert).toHaveBeenCalledTimes(1);
      expect(convert.mock.calls[0]![0]).toMatchObject({ pageHrefs: { "index.mdx": "/", "guide.mdx": "/guide" } });
    });

    it("needs the ownership tick of the person, and no GitHub App", async () => {
      expect(code(await startSite().catch((error: unknown) => error))).toBe("ownership_not_confirmed");
      expect(await db.select().from(schema.projects)).toEqual([]);

      const started = await startSite(true);
      expect(started).toMatchObject({ kind: "project", sourceKind: "site", repository: "acme.com/docs/guide" });
      await settled();
      const state = await projectImports.read(started.projectId!);
      expect(state.import).toMatchObject({ status: "ready", error: null, comparison: compared });
      const [row] = await db.select().from(schema.docsImports).where(eq(schema.docsImports.id, started.id));
      expect(row).toMatchObject({ githubRepositoryId: null, sourceKind: "site" });
      expect(row?.ownershipConfirmedAt).toBeInstanceOf(Date);
      // The project takes the name that the docs give themselves.
      const [project] = await db.select({ name: schema.projects.name }).from(schema.projects).where(eq(schema.projects.id, started.projectId!));
      expect(project?.name).toBe("Acme Docs");
    });

    it("a site preview is kept with the ownership tick, and with no GitHub App", async () => {
      const { token } = await previews.start({ repository: link, clientIpKey: null });
      await settled();
      expect(code(await previews.claim({ token, userId, team: null }).catch((error: unknown) => error))).toBe("ownership_not_confirmed");
      const claimed = await previews.claim({ token, userId, team: null, confirmOwnership: true });
      expect(claimed).toMatchObject({ kind: "project", sourceKind: "site" });
      const [row] = await db.select().from(schema.docsImports).where(eq(schema.docsImports.id, claimed!.id));
      expect(row).toMatchObject({ githubRepositoryId: null, userId });
      expect(row?.ownershipConfirmedAt).toBeInstanceOf(Date);
    });

    it("syncs by reading the site again, and keeps the notes of the reader in the report", async () => {
      const note = { sourcePath: "docs.json", href: null, detail: "Language fr", message: "Doxa copies one language from a live site." };
      liveSite.read = async () => snapshot("a".repeat(64), [note]);
      const { id, projectId } = await startSite(true);
      await settled();
      const first = await imports.find(id);
      expect(first?.report).toMatchObject({ skipped: { count: 1, items: [note] } });

      liveSite.read = async () => snapshot("b".repeat(64));
      site({ "/": mdx("Page /", "Home"), "/guide": mdx("Page /guide", "New guide") });
      await projectImports.sync({ projectId: projectId!, userId });
      await settled();
      expect(liveSite.calls).toBe(2);
      expect((await projectImports.read(projectId!)).latestSync).toMatchObject({ status: "ready", sourceKind: "site", commit: "b".repeat(64) });
      expect(await livePages(projectId!)).toMatchObject({ "/guide": mdx("Page /guide", "New guide") });
    });

    it("a site that refuses the reader fails with the message for the owner", async () => {
      liveSite.read = async () => Promise.reject(new DocsImportError("docs_site_blocked"));
      const { token } = await previews.start({ repository: link, clientIpKey: null });
      await settled();
      await expect(previews.read(token)).resolves.toMatchObject({
        status: "failed",
        error: { code: "docs_site_blocked", message: expect.stringContaining("DoxaImporter") },
      });
    });

    it("compares a repository import with an address that the person gives, one at a time", async () => {
      site({ "/": mdx("Page /", "Home"), "/guide": mdx("Page /guide", "Guide") });
      await installApp(userId);
      const { projectId } = await start();
      await settled();
      const id = projectId!;
      expect((await projectImports.read(id)).import).toMatchObject({ sourceKind: "repository", sourceSiteUrl: null, comparison: null });
      expect(code(await projectImports.compareWithSite({ projectId: id }).catch((error: unknown) => error))).toBe("docs_site_unreadable");

      await expect(projectImports.compareWithSite({ projectId: id, siteUrl: "https://acme.com/docs" })).resolves.toMatchObject({ comparison: null });
      await settled();
      expect((await projectImports.read(id)).import).toMatchObject({ sourceSiteUrl: "https://acme.com/docs", comparison: compared });

      const running = (updatedAt: Date) =>
        db.update(schema.docsImports).set({
          comparison: { ...compared, siteUrl: "https://acme.com/docs", status: "running", startedAt: "x", updatedAt: updatedAt.toISOString(), finishedAt: null, pageCount: 2, pages: [], unreadablePages: [], onlyLive: null, message: null },
        });
      await running(new Date());
      expect(code(await projectImports.compareWithSite({ projectId: id }).catch((error: unknown) => error))).toBe("import_in_progress");
      // Its process is gone.
      await running(new Date(Date.now() - 60 * 60_000));
      expect((await projectImports.read(id)).import?.comparison).toMatchObject({ status: "failed", message: expect.stringContaining("stopped") });
      await projectImports.compareWithSite({ projectId: id });
      await settled();
      expect((await projectImports.read(id)).import?.comparison).toMatchObject(compared);
    });

    it("the cron starts a comparison that never ran", async () => {
      site({ "/": mdx("Page /", "Home"), "/guide": mdx("Page /guide", "Guide") });
      await installApp(userId);
      const { projectId } = await start();
      await settled();
      await db.update(schema.docsImports).set({ sourceSiteUrl: "https://acme.com/docs" });
      await runDocsImportMaintenance(env, deps.defer);
      await settled();
      expect((await projectImports.read(projectId!)).import?.comparison).toMatchObject(compared);
      fetched.mockClear();
      await runDocsImportMaintenance(env, deps.defer);
      await settled();
      expect(fetched).not.toHaveBeenCalled();
    });
  });

  it("the cron finishes a stopped import and gives up after three runs", async () => {
    await installApp(userId);
    const started = await start();
    await settled();
    const interrupted = async (attempts: number) => {
      const row = await imports.createSync({
        kind: "sync",
        status: "running",
        projectId: started.projectId!,
        userId,
        sourceRepository: "acme/docs",
        attempts,
        leaseExpiresAt: new Date(Date.now() - 1_000),
      });
      await runDocsImportMaintenance(env, deps.defer);
      await settled();
      return imports.find(row!.id);
    };
    await expect(interrupted(1)).resolves.toMatchObject({ status: "ready", attempts: 2 });
    await expect(interrupted(3)).resolves.toMatchObject({ status: "failed", errorCode: "import_failed" });
    // A failed sync leaves the site alone.
    expect(await livePages(started.projectId!)).toEqual({ "/": "Home", "/guide": "Guide" });
  });

  it("the cron deletes a preview only after its last link expired", async () => {
    const first = await startPreview("1.1.1.1");
    const second = await startPreview("2.2.2.2");
    await settled();
    const past = new Date(Date.now() - 1_000);
    await db.update(schema.projects).set({ createdAt: new Date(Date.now() - 2 * 60 * 60 * 1_000) });
    await db.update(schema.docsImports).set({ expiresAt: past }).where(eq(schema.docsImports.clientIpKey, "1.1.1.1"));
    await runDocsImportMaintenance(env, deps.defer);
    await expect(previews.read(second.token)).resolves.toMatchObject({ status: "ready" });
    expect(code(await previews.read(first.token).catch((error: unknown) => error))).toBe("import_expired");

    await db.update(schema.docsImports).set({ expiresAt: past });
    await runDocsImportMaintenance(env, deps.defer);
    expect(await db.select().from(schema.projects)).toEqual([]);
    expect(code(await previews.read(second.token).catch((error: unknown) => error))).toBe("import_expired");
  });

  it("Doxabot does not work on an imported project", async () => {
    await installApp(userId);
    const { projectId } = await start();
    await settled();
    await expect(new DoxabotSettingsRepository(env).getProjectState(projectId!)).resolves.toMatchObject({ isImported: true });
    await expect(
      GenerationStartService.fromEnv(env, deps).start({ userId, projectId: projectId!, force: true }),
    ).resolves.toMatchObject({ outcome: "import_not_adopted" });
  });
});
