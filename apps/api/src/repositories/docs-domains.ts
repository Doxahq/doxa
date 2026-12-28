import { and, asc, count, eq, inArray, not, or } from "drizzle-orm";
import { PlanLimitError } from "@doxahq/billing";
import { createDb, schema } from "@doxahq/db";
import { readDocsSearchTarget } from "../services/docs-search/site-provider";
import { createDocsProxyHostname } from "@doxahq/contracts/docs-public-url";
import type {
  DocsDomainCertificateMethod,
  DocsDomainDto,
  DocsDomainProvider,
  DocsDomainResolution,
  DocsDomainSslValidationRecord,
  DocsDomainStatus,
  DocsDomainVerificationStatus,
} from "@doxahq/contracts";
import type { Env } from "../env";
import { resolveDocsAccessPolicy } from "../services/docs-access";
import type { DocsDomainRoutingState } from "../services/docs-domain-routing";
import { parseDocsAddress } from "../utils/docs-address";
import { normalizeDocsHostname } from "../utils/hostname";
import {
  withDocsCacheInvalidation,
  withDocsPublicationEffects,
} from "./docs-cache-mutation";
import type { DocsMutationTransaction } from "./docs-cache-invalidations";
import {
  canonicalDomainCondition,
  canonicalDomainOrder,
  isCanonicalDomain,
  isCustomerDomainRow,
  isRoutableDomainRow,
  waitsForDnsChangeRow,
} from "./docs-canonical-domain";

export const RETIRED_DOCS_BASE_DOMAINS = ["docs.doxa.so"] as const;

/**
 * The host of the official Doxa docs. Its name is a retired base domain, so
 * only the project in `DOXA_OFFICIAL_DOCS_PROJECT_ID` can connect it. Every
 * name under it stays reserved, for the links to old generated sites.
 */
export const OFFICIAL_DOCS_HOSTNAME = "docs.doxa.so";

export type CreateCustomDocsDomainErrorCode =
  | "invalid_hostname"
  | "reserved_hostname"
  | "project_not_found"
  | "hostname_taken"
  | "subpath_taken"
  | "subpath_unavailable";

export class CreateCustomDocsDomainError extends Error {
  constructor(readonly code: CreateCustomDocsDomainErrorCode) {
    super(getCreateCustomDocsDomainMessage(code));
  }
}

export interface DocsDomainProvisioningState {
  provider: DocsDomainProvider;
  providerHostnameId: string;
  providerStatus: string | null;
  providerSslStatus: string | null;
  verificationStatus: DocsDomainVerificationStatus;
  ownershipVerification: {
    type: string | null;
    name: string | null;
    value: string | null;
  } | null;
  ownershipVerificationHttp: {
    url: string | null;
    body: string | null;
  } | null;
  sslValidationRecords: DocsDomainSslValidationRecord[];
  verificationError: string | null;
}

type DocsDomainRow = typeof schema.docsDomains.$inferSelect;

/** A hostname, and the public URL when it is the proxy host of a subpath. */
export interface PreferredDocsAddress {
  hostname: string;
  publicUrl: string | null;
}

export class DocsDomainsRepository {
  private readonly db;

  constructor(
    private readonly env: Pick<
      Env,
      | "DATABASE_URL"
      | "HYPERDRIVE"
      | "HYPERDRIVE_CACHE_DISABLED"
      | "DOCS_CACHE_INVALIDATOR"
      | "DOCS_BASE_DOMAIN"
      | "DOXA_RENDERER_RELEASE_ID"
      | "PRERENDER_QUEUE"
    >,
  ) {
    this.db = createDb(env);
  }

  async listForProject(input: {
    userId: string;
    projectId: string;
  }): Promise<DocsDomainDto[] | null> {
    const site = await this.getOwnedSite(input);
    if (!site) return null;

    const rows = await this.db
      .select()
      .from(schema.docsDomains)
      .where(eq(schema.docsDomains.projectId, site.projectId))
      .orderBy(asc(schema.docsDomains.createdAt));

    return rows.map(toDocsDomainDto);
  }

  async createCustomDomain(input: {
    userId: string;
    projectId: string;
    hostname: string;
    docsBaseDomain?: string;
    /** The one project that can connect the official docs host; see `OFFICIAL_DOCS_HOSTNAME`. */
    officialDocsProjectId?: string;
    customDomainLimit: number;
    certificateMethod?: DocsDomainCertificateMethod;
  }): Promise<DocsDomainDto> {
    const normalizedHostname = validateCustomDocsHostname({
      hostname: input.hostname,
      docsBaseDomain: input.docsBaseDomain,
      projectId: input.projectId,
      officialDocsProjectId: input.officialDocsProjectId,
    });

    const site = await this.requireOwnedSite(input);

    return this.insertCustomerDomain(site, input.customDomainLimit, {
      hostname: normalizedHostname,
      kind: "custom_domain",
      status: "disabled",
      certificateMethod: input.certificateMethod,
      takenError: "hostname_taken",
    });
  }

  /**
   * Adds the site's subpath. Its row holds the site's proxy host, so the unique
   * hostname allows one subpath for each site. It is active at once, but the
   * resolver answers for it only after its first route check passes.
   */
  async createSubpath(input: {
    userId: string;
    projectId: string;
    hostname: string;
    basePath: string;
    docsBaseDomain?: string;
    customDomainLimit: number;
  }): Promise<DocsDomainDto> {
    const publicHostname = validateCustomDocsHostname({
      hostname: input.hostname,
      docsBaseDomain: input.docsBaseDomain,
    });
    if (!input.docsBaseDomain) {
      throw new CreateCustomDocsDomainError("subpath_unavailable");
    }
    const site = await this.requireOwnedSite(input);

    return this.insertCustomerDomain(site, input.customDomainLimit, {
      hostname: createDocsProxyHostname(
        { id: site.siteId, slug: site.siteSlug },
        input.docsBaseDomain,
      ),
      publicUrl: `https://${publicHostname}${input.basePath}`,
      kind: "subpath",
      status: "active",
      takenError: "subpath_taken",
    });
  }

  private async insertCustomerDomain(
    site: { projectId: string; siteId: string },
    limit: number,
    domain: {
      hostname: string;
      publicUrl?: string;
      kind: "custom_domain" | "subpath";
      status: DocsDomainStatus;
      certificateMethod?: DocsDomainCertificateMethod;
      takenError: CreateCustomDocsDomainErrorCode;
    },
  ): Promise<DocsDomainDto> {
    const { takenError, ...values } = domain;
    return withDocsCacheInvalidation(
      this.db,
      this.env,
      async (transaction, enqueue) => {
        await assertCustomerDomainFits(transaction, site.projectId, limit);

        const [existingHostname] = await transaction
          .select({ id: schema.docsDomains.id })
          .from(schema.docsDomains)
          .where(eq(schema.docsDomains.hostname, values.hostname))
          .limit(1);
        if (existingHostname) {
          throw new CreateCustomDocsDomainError(takenError);
        }

        const [row] = await transaction
          .insert(schema.docsDomains)
          .values({
            projectId: site.projectId,
            siteId: site.siteId,
            verificationStatus: "pending",
            ...values,
          })
          .returning();

        await enqueue({ siteId: site.siteId, hostname: values.hostname });
        return toDocsDomainDto(row);
      },
    );
  }

  /**
   * The customer address that each project shows as its docs URL: a working
   * subpath first, then the oldest verified custom domain. A domain that waits
   * for its DNS change still opens the old site, so it does not count.
   */
  async listPreferredAddresses(
    projectIds: string[],
  ): Promise<Map<string, PreferredDocsAddress>> {
    if (projectIds.length === 0) return new Map();

    const rows = await this.db
      .select({
        projectId: schema.docsDomains.projectId,
        hostname: schema.docsDomains.hostname,
        publicUrl: schema.docsDomains.publicUrl,
      })
      .from(schema.docsDomains)
      .where(
        and(
          inArray(schema.docsDomains.projectId, projectIds),
          isRoutableDomainRow(),
          or(
            and(
              eq(schema.docsDomains.kind, "custom_domain"),
              not(waitsForDnsChangeRow()),
            ),
            and(
              eq(schema.docsDomains.kind, "subpath"),
              eq(schema.docsDomains.routingStatus, "healthy"),
            ),
          ),
        ),
      )
      .orderBy(...canonicalDomainOrder());

    const addresses = new Map<string, PreferredDocsAddress>();
    for (const { projectId, ...address } of rows) {
      if (!addresses.has(projectId)) addresses.set(projectId, address);
    }
    return addresses;
  }

  async getForProject(input: {
    userId: string;
    projectId: string;
    domainId: string;
  }): Promise<DocsDomainDto | null> {
    const site = await this.getOwnedSite(input);
    if (!site) return null;

    const [domain] = await this.db
      .select()
      .from(schema.docsDomains)
      .where(
        and(
          eq(schema.docsDomains.id, input.domainId),
          eq(schema.docsDomains.projectId, site.projectId),
        ),
      )
      .limit(1);

    return domain ? toDocsDomainDto(domain) : null;
  }

  applyProvisioning(input: {
    userId: string;
    projectId: string;
    domainId: string;
    status: DocsDomainStatus;
    provisioning: DocsDomainProvisioningState;
    routing: DocsDomainRoutingState;
  }): Promise<DocsDomainDto | null> {
    const { provisioning } = input;
    return this.applyDomainState(input, () => ({
      status: input.status,
      verificationStatus: provisioning.verificationStatus,
      provider: provisioning.provider,
      providerHostnameId: provisioning.providerHostnameId,
      providerStatus: provisioning.providerStatus,
      providerSslStatus: provisioning.providerSslStatus,
      ownershipVerificationType:
        provisioning.ownershipVerification?.type ?? null,
      ownershipVerificationName:
        provisioning.ownershipVerification?.name ?? null,
      ownershipVerificationValue:
        provisioning.ownershipVerification?.value ?? null,
      ownershipVerificationHttpUrl:
        provisioning.ownershipVerificationHttp?.url ?? null,
      ownershipVerificationHttpBody:
        provisioning.ownershipVerificationHttp?.body ?? null,
      sslValidationRecords: provisioning.sslValidationRecords,
      verificationError: provisioning.verificationError,
    }));
  }

  /**
   * Stores the route check of a subpath. The check is also the proof of
   * ownership: only the owner of `example.com` can make `/docs` reach this
   * site. One pass verifies the subpath. A later failure keeps it verified, so
   * a short outage never takes pages away from readers who still arrive.
   */
  applySubpathCheck(input: {
    userId: string;
    projectId: string;
    domainId: string;
    routing: DocsDomainRoutingState;
  }): Promise<DocsDomainDto | null> {
    return this.applyDomainState(input, (previous) => ({
      verificationStatus:
        input.routing.status === "healthy"
          ? "verified"
          : previous.verificationStatus,
    }));
  }

  private async applyDomainState(
    input: {
      userId: string;
      projectId: string;
      domainId: string;
      routing: DocsDomainRoutingState;
    },
    toValues: (previous: DocsDomainRow) => Partial<DocsDomainRow>,
  ): Promise<DocsDomainDto | null> {
    const site = await this.getOwnedSite(input);
    if (!site) return null;

    return withDocsPublicationEffects(
      this.db,
      this.env,
      async (tx, enqueue, enqueuePrerender) => {
        const [previous] = await tx
          .select()
          .from(schema.docsDomains)
          .where(
            and(
              eq(schema.docsDomains.id, input.domainId),
              eq(schema.docsDomains.projectId, site.projectId),
            ),
          )
          .for("update")
          .limit(1);
        if (!previous) return null;

        const [domain] = await tx
          .update(schema.docsDomains)
          .set({
            ...toValues(previous),
            routingStatus: input.routing.status,
            routingHttpStatus: input.routing.httpStatus,
            routingError: input.routing.error,
            routingCheckedAt: input.routing.checkedAt,
            lastCheckedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(schema.docsDomains.id, input.domainId),
              eq(schema.docsDomains.projectId, site.projectId),
            ),
          )
          .returning();

        // A task resyncs every hostname of the site, so the other addresses
        // start or stop redirecting to this domain too.
        if (
          domain &&
          (isRoutableDomain(previous) !== isRoutableDomain(domain) ||
            isCanonicalDomain(previous) !== isCanonicalDomain(domain))
        ) {
          await enqueue({ siteId: domain.siteId, hostname: domain.hostname });
          if (isRoutableDomain(domain) && site.publishedVersionId) {
            await enqueuePrerender({
              siteId: domain.siteId,
              publishedVersionId: site.publishedVersionId,
              hostname: domain.hostname,
              reason: "hostname_activation",
            });
          }
        }
        return domain ? toDocsDomainDto(domain) : null;
      },
    );
  }

  async deleteForProject(input: {
    userId: string;
    projectId: string;
    domainId: string;
  }): Promise<boolean> {
    const site = await this.getOwnedSite(input);
    if (!site) return false;

    return withDocsCacheInvalidation(
      this.db,
      this.env,
      async (tx, enqueue) => {
        const [domain] = await tx
          .delete(schema.docsDomains)
          .where(
            and(
              eq(schema.docsDomains.id, input.domainId),
              eq(schema.docsDomains.projectId, site.projectId),
            ),
          )
          .returning({
            siteId: schema.docsDomains.siteId,
            hostname: schema.docsDomains.hostname,
          });

        if (domain)
          await enqueue({ siteId: domain.siteId, hostname: domain.hostname });
        return Boolean(domain);
      },
    );
  }

  /**
   * The one public address of the site, see `docs-canonical-domain.ts`. Null
   * while no customer domain works, so the `doxa.page` hostname serves the site.
   */
  async findCanonicalAddress(
    siteId: string,
  ): Promise<PreferredDocsAddress | null> {
    const [row] = await this.db
      .select({
        hostname: schema.docsDomains.hostname,
        publicUrl: schema.docsDomains.publicUrl,
      })
      .from(schema.docsDomains)
      .where(canonicalDomainCondition(siteId))
      .orderBy(...canonicalDomainOrder())
      .limit(1);
    return row ?? null;
  }

  async resolveByHostname(
    hostname: string,
  ): Promise<DocsDomainResolution | null> {
    const normalizedHostname = normalizeDocsHostname(hostname);
    if (!normalizedHostname) return null;

    const [row] = await this.db
      .select({
        siteId: schema.docsSites.id,
        projectId: schema.docsSites.projectId,
        projectSlug: schema.docsSites.slug,
        publishedVersionId: schema.docsSites.publishedVersionId,
        artifactPrefix: schema.docsVersions.artifactPrefix,
        manifestPath: schema.docsVersions.manifestPath,
        hostname: schema.docsDomains.hostname,
        domainKind: schema.docsDomains.kind,
        publicUrl: schema.docsDomains.publicUrl,
        searchProvider: schema.docsSites.searchProvider,
        searchIndexKey: schema.docsSites.searchIndexKey,
      })
      .from(schema.docsDomains)
      .innerJoin(
        schema.docsSites,
        eq(schema.docsDomains.siteId, schema.docsSites.id),
      )
      .innerJoin(
        schema.docsVersions,
        eq(schema.docsSites.publishedVersionId, schema.docsVersions.id),
      )
      .where(
        and(
          eq(schema.docsDomains.hostname, normalizedHostname),
          isRoutableDomainRow(),
        ),
      )
      .limit(1);

    if (!row?.publishedVersionId) return null;
    return {
      siteId: row.siteId,
      projectId: row.projectId,
      projectSlug: row.projectSlug,
      publishedVersionId: row.publishedVersionId,
      artifactPrefix: row.artifactPrefix,
      manifestPath: row.manifestPath,
      accessPolicy: resolveDocsAccessPolicy({
        isGenerationPreview: false,
        previewVisibility: "private",
        gateEnabled: false,
      }),
      ...readDocsSearchTarget(row),
      hostname: row.hostname,
      domainKind: row.domainKind,
      ...(row.publicUrl ? { publicUrl: row.publicUrl } : {}),
    };
  }

  private async requireOwnedSite(input: { userId: string; projectId: string }) {
    const site = await this.getOwnedSite(input);
    if (!site) throw new CreateCustomDocsDomainError("project_not_found");
    return site;
  }

  private async getOwnedSite(input: { userId: string; projectId: string }) {
    const [site] = await this.db
      .select({
        projectId: schema.projects.id,
        siteId: schema.docsSites.id,
        siteSlug: schema.docsSites.slug,
        publishedVersionId: schema.docsSites.publishedVersionId,
      })
      .from(schema.projects)
      .innerJoin(
        schema.docsSites,
        eq(schema.projects.id, schema.docsSites.projectId),
      )
      .where(
        and(
          eq(schema.projects.id, input.projectId),
          eq(schema.projects.userId, input.userId),
        ),
      )
      .limit(1);

    return site ?? null;
  }
}

function isRoutableDomain(domain: {
  status: DocsDomainStatus;
  verificationStatus: DocsDomainVerificationStatus;
}): boolean {
  return domain.status === "active" && domain.verificationStatus === "verified";
}

/**
 * Refuses a domain over the plan limit. The project row stays locked until the
 * transaction ends, so two adds at the same moment cannot both pass.
 */
async function assertCustomerDomainFits(
  transaction: DocsMutationTransaction,
  projectId: string,
  limit: number,
): Promise<void> {
  const [lockedProject] = await transaction
    .select({ id: schema.projects.id })
    .from(schema.projects)
    .where(eq(schema.projects.id, projectId))
    .for("update")
    .limit(1);
  if (!lockedProject) {
    throw new CreateCustomDocsDomainError("project_not_found");
  }

  const [domains] = await transaction
    .select({ value: count() })
    .from(schema.docsDomains)
    .where(
      and(eq(schema.docsDomains.projectId, projectId), isCustomerDomainRow()),
    );
  if (domains.value >= limit) {
    throw new PlanLimitError({
      key: "site.custom_domains",
      limit,
      used: domains.value,
    });
  }
}

function toDocsDomainDto(domain: DocsDomainRow): DocsDomainDto {
  return {
    id: domain.id,
    projectId: domain.projectId,
    siteId: domain.siteId,
    hostname: domain.hostname,
    publicUrl: domain.publicUrl,
    kind: domain.kind,
    status: domain.status,
    verificationStatus: domain.verificationStatus,
    provider: toDocsDomainProvider(domain.provider),
    providerHostnameId: domain.providerHostnameId,
    providerStatus: domain.providerStatus,
    providerSslStatus: domain.providerSslStatus,
    ownershipVerification:
      domain.ownershipVerificationName || domain.ownershipVerificationValue
        ? {
            type: domain.ownershipVerificationType,
            name: domain.ownershipVerificationName,
            value: domain.ownershipVerificationValue,
          }
        : null,
    ownershipVerificationHttp:
      domain.ownershipVerificationHttpUrl ||
      domain.ownershipVerificationHttpBody
        ? {
            url: domain.ownershipVerificationHttpUrl,
            body: domain.ownershipVerificationHttpBody,
          }
        : null,
    sslValidationRecords: domain.sslValidationRecords ?? [],
    certificateMethod: domain.certificateMethod,
    dnsRecord: null,
    verificationError: domain.verificationError,
    routingStatus: domain.routingStatus,
    routingHttpStatus: domain.routingHttpStatus,
    routingError: domain.routingError,
    routingCheckedAt: domain.routingCheckedAt?.toISOString() ?? null,
    createdAt: domain.createdAt.toISOString(),
    updatedAt: domain.updatedAt.toISOString(),
  };
}

function toDocsDomainProvider(
  provider: string | null,
): DocsDomainProvider | null {
  return provider === "cloudflare" ? provider : null;
}

function isPublicCustomHostname(hostname: string): boolean {
  return hostname.includes(".") && hostname !== "localhost";
}

export function isHostnameWithinBaseDomain(
  hostname: string,
  baseDomain: string,
): boolean {
  return hostname === baseDomain || hostname.endsWith(`.${baseDomain}`);
}

export function validateCustomDocsHostname(input: {
  hostname: string;
  docsBaseDomain?: string;
  /** The project that connects the hostname. */
  projectId?: string;
  officialDocsProjectId?: string;
}): string {
  const address = parseDocsAddress(input.hostname);
  if (
    !address ||
    address.basePath !== null ||
    !isPublicCustomHostname(address.hostname)
  ) {
    throw new CreateCustomDocsDomainError("invalid_hostname");
  }
  const normalizedHostname = address.hostname;
  if (isOfficialDocsConnect(normalizedHostname, input)) {
    return normalizedHostname;
  }

  const activeBaseDomain = input.docsBaseDomain
    ? normalizeDocsHostname(input.docsBaseDomain)
    : null;
  const reservedBaseDomains = [
    activeBaseDomain,
    ...RETIRED_DOCS_BASE_DOMAINS,
  ].filter((baseDomain): baseDomain is string => Boolean(baseDomain));

  if (
    reservedBaseDomains.some((baseDomain) =>
      isHostnameWithinBaseDomain(normalizedHostname, baseDomain),
    )
  ) {
    throw new CreateCustomDocsDomainError("reserved_hostname");
  }

  return normalizedHostname;
}

/** True only for the exact official host, connected by the configured project. */
function isOfficialDocsConnect(
  hostname: string,
  input: { projectId?: string; officialDocsProjectId?: string },
): boolean {
  const officialProjectId = input.officialDocsProjectId?.trim();
  return (
    hostname === OFFICIAL_DOCS_HOSTNAME &&
    Boolean(officialProjectId) &&
    input.projectId === officialProjectId
  );
}

function getCreateCustomDocsDomainMessage(
  code: CreateCustomDocsDomainErrorCode,
): string {
  switch (code) {
    case "invalid_hostname":
      return "Enter a valid address, such as docs.example.com or example.com/docs.";
    case "reserved_hostname":
      return "This hostname is reserved for Doxa-managed docs domains.";
    case "project_not_found":
      return "Project not found.";
    case "hostname_taken":
      return "This hostname is already connected to another docs project.";
    case "subpath_taken":
      return "This site already has a subpath. Delete it before you add another one.";
    case "subpath_unavailable":
      return "Docs on a subpath are not configured for this environment.";
  }
}
