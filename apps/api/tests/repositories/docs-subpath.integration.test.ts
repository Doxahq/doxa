import { PlanLimitError } from "@doxahq/billing";
import { createDb, schema } from "@doxahq/db";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";

import {
  CreateCustomDocsDomainError,
  DocsDomainsRepository,
  type DocsDomainProvisioningState,
} from "../../src/repositories/docs-domains";
import { DocsPrerenderTasksRepository } from "../../src/repositories/docs-prerender-tasks";
import type { DocsDomainRoutingState } from "../../src/services/docs-domain-routing";
import { resolveDocsHost } from "../../src/services/docs-host-resolution";

/**
 * Docs on a subpath on a real Postgres: the plan limit, which address wins, and
 * which hosts get saved HTML are SQL rules. To run it, migrate an empty
 * database and set DOCS_SUBPATH_TEST_DATABASE_URL. It deletes every project in
 * that database, so never point it at a database you need.
 */
const databaseUrl = process.env.DOCS_SUBPATH_TEST_DATABASE_URL;

const HEALTHY: DocsDomainRoutingState = {
  status: "healthy",
  httpStatus: 204,
  error: null,
  checkedAt: new Date(),
};
const FAILED: DocsDomainRoutingState = { ...HEALTHY, status: "failed", error: "Add the proxy rule." };
const PROVISIONED: DocsDomainProvisioningState = {
  provider: "cloudflare",
  providerHostnameId: "cf-1",
  providerStatus: "active",
  providerSslStatus: "active",
  verificationStatus: "verified",
  ownershipVerification: null,
  ownershipVerificationHttp: null,
  sslValidationRecords: [],
  verificationError: null,
};

describe.skipIf(!databaseUrl)("docs on a subpath", () => {
  const env = {
    DATABASE_URL: databaseUrl ?? "postgresql://not-set.invalid/skipped",
    DOCS_BASE_DOMAIN: "doxa.page",
    DOXA_RENDERER_RELEASE_ID: "b".repeat(64),
  } as never;
  const db = createDb(env);
  const domains = new DocsDomainsRepository(env);
  const tasks = new DocsPrerenderTasksRepository(env);
  let ids: { userId: string; projectId: string };
  let siteId: string;

  const addSubpath = (basePath = "/docs", customDomainLimit = 4) =>
    domains.createSubpath({
      ...ids,
      hostname: "example.com",
      basePath,
      docsBaseDomain: "doxa.page",
      customDomainLimit,
    });
  const addCustomDomain = (customDomainLimit = 4) =>
    domains.createCustomDomain({ ...ids, hostname: "docs.example.com", docsBaseDomain: "doxa.page", customDomainLimit });
  const checkSubpath = (domainId: string, routing: DocsDomainRoutingState) =>
    domains.applySubpathCheck({ ...ids, domainId, routing });
  const connectCustomDomain = async () => {
    const domain = await addCustomDomain();
    await domains.applyProvisioning({
      ...ids,
      domainId: domain.id,
      status: "active",
      provisioning: PROVISIONED,
      routing: HEALTHY,
    });
  };
  const openTasks = async () => {
    await tasks.reconcile();
    const rows = await db
      .select({
        hostname: schema.docsPrerenderTasks.hostname,
        publicUrl: schema.docsPrerenderTasks.publicUrl,
        status: schema.docsPrerenderTasks.status,
      })
      .from(schema.docsPrerenderTasks)
      .where(eq(schema.docsPrerenderTasks.siteId, siteId));
    return rows
      .filter(({ status }) => status !== "obsolete")
      .map(({ hostname, publicUrl }) => publicUrl ?? hostname)
      .sort();
  };
  const clearTestData = () => db.execute(sql`delete from projects`);

  beforeEach(async () => {
    await clearTestData();
    ids = { userId: crypto.randomUUID(), projectId: crypto.randomUUID() };
    siteId = crypto.randomUUID();
    const versionId = crypto.randomUUID();
    await db.insert(schema.user).values({
      id: ids.userId,
      name: "Test",
      email: `${ids.userId}@example.com`,
      emailVerified: true,
    });
    await db.insert(schema.projects).values({ id: ids.projectId, userId: ids.userId, name: "Acme", slug: "acme" } as never);
    await db.insert(schema.docsSites).values({ id: siteId, projectId: ids.projectId, slug: "acme" });
    await db.insert(schema.docsVersions).values({
      id: versionId,
      siteId,
      versionNumber: 1,
      artifactPrefix: `sites/${siteId}/versions/${versionId}`,
      manifestPath: `sites/${siteId}/versions/${versionId}/manifest.json`,
      generationStatePrefix: `sites/${siteId}/generation/${versionId}`,
    });
    await db.update(schema.docsSites).set({ publishedVersionId: versionId }).where(eq(schema.docsSites.id, siteId));
  });

  afterAll(clearTestData);

  it("the Free plan allows a custom domain or a subpath, not both", async () => {
    await addSubpath("/docs", 1);
    await expect(addCustomDomain(1)).rejects.toBeInstanceOf(PlanLimitError);

    await db.delete(schema.docsDomains);
    await addCustomDomain(1);
    await expect(addSubpath("/docs", 1)).rejects.toBeInstanceOf(PlanLimitError);
  });

  it("a site has one subpath", async () => {
    await addSubpath();
    await expect(addSubpath("/help")).rejects.toEqual(new CreateCustomDocsDomainError("subpath_taken"));
  });

  it("answers for the proxy host only after the first check passes, and then through outages", async () => {
    const subpath = await addSubpath();
    expect(subpath).toMatchObject({
      hostname: "acme--proxy.doxa.page",
      publicUrl: "https://example.com/docs",
      verificationStatus: "pending",
    });
    expect(await resolveDocsHost(env, "acme--proxy.doxa.page")).toBeNull();

    await checkSubpath(subpath.id, FAILED);
    expect(await resolveDocsHost(env, "acme--proxy.doxa.page")).toBeNull();

    await checkSubpath(subpath.id, HEALTHY);
    await checkSubpath(subpath.id, FAILED);
    expect(await resolveDocsHost(env, "acme--proxy.doxa.page")).toMatchObject({
      domainKind: "subpath",
      publicUrl: "https://example.com/docs",
    });
  });

  it("a working subpath wins over the custom domain, and a broken one gives it back", async () => {
    await connectCustomDomain();
    expect(await resolveDocsHost(env, "acme.doxa.page")).toMatchObject({ canonicalHostname: "docs.example.com" });

    const subpath = await addSubpath();
    await checkSubpath(subpath.id, HEALTHY);
    for (const hostname of ["acme.doxa.page", "docs.example.com"]) {
      const resolution = await resolveDocsHost(env, hostname);
      expect(resolution?.canonicalUrl).toBe("https://example.com/docs");
      expect(resolution?.canonicalHostname).toBeUndefined();
    }
    expect((await resolveDocsHost(env, "acme--proxy.doxa.page"))?.canonicalUrl).toBeUndefined();
    expect((await domains.listPreferredAddresses([ids.projectId])).get(ids.projectId)?.publicUrl).toBe(
      "https://example.com/docs",
    );

    await checkSubpath(subpath.id, FAILED);
    expect(await resolveDocsHost(env, "docs.example.com")).not.toHaveProperty("canonicalUrl");
    expect(await resolveDocsHost(env, "acme.doxa.page")).toMatchObject({ canonicalHostname: "docs.example.com" });
  });

  it("only the addresses that serve pages get saved HTML", async () => {
    expect(await openTasks()).toEqual(["acme.doxa.page"]);
    await connectCustomDomain();
    expect(await openTasks()).toEqual(["docs.example.com"]);

    const subpath = await addSubpath();
    await checkSubpath(subpath.id, HEALTHY);
    expect(await openTasks()).toEqual(["https://example.com/docs"]);

    // The same proxy host with another public URL is another render.
    await domains.deleteForProject({ ...ids, domainId: subpath.id });
    const moved = await addSubpath("/help");
    await checkSubpath(moved.id, HEALTHY);
    expect(await openTasks()).toEqual(["https://example.com/help"]);
  });

  it("gives the pre-renderer the public URL of the task", async () => {
    const subpath = await addSubpath();
    await checkSubpath(subpath.id, HEALTHY);
    await tasks.reconcile();

    const claimed = await tasks.claim();
    expect(claimed).toHaveLength(1);
    expect(claimed[0]?.resolution.siteUrl).toBe("https://example.com/docs");
    expect(claimed[0]?.identity.trustedRequestOrigin).toBe("https://acme--proxy.doxa.page");
    await expect(
      tasks.validate({
        taskId: claimed[0]!.taskId,
        claimToken: claimed[0]!.claimToken,
        identity: claimed[0]!.identity,
      }),
    ).resolves.toEqual({ status: "active" });
  });
});
