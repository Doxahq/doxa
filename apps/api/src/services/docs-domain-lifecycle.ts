import {
  isCustomerDocsDomainKind,
  preparesCertificateFirst,
  waitsForDnsChange,
  type DocsDomainCertificateMethod,
  type DocsDomainCollectionDto,
  type DocsDomainDto,
} from "@doxahq/contracts";
import { docsDomainAddress } from "@doxahq/contracts/docs-public-url";
import type { Env } from "../env";
import {
  CreateCustomDocsDomainError,
  DocsDomainsRepository,
  type DocsDomainProvisioningState,
} from "../repositories/docs-domains";
import {
  CloudflareCustomHostnameError,
  createCloudflareCustomHostnamesClient,
  type CloudflareCustomHostnamesClient,
} from "./cloudflare-custom-hostnames";
import type { DocsDomainLimitPolicy } from "./docs-domain-limit-policy";
import { planSeamsFromEnv } from "./billing/plan-seams";
import { domainNotifierFromEnv, type DomainNotifier } from "./email/notifications";
import {
  createDocsDomainRoutingProbe,
  createPendingDocsDomainRoutingState,
  type DocsDomainRoutingProbe,
  type DocsDomainRoutingState,
} from "./docs-domain-routing";
import { toSafeErrorLog } from "../http/error-log";
import type { ProductAnalytics } from "@doxahq/analytics";
import { productAnalyticsOf } from "./analytics/product-analytics";
import { parseDocsAddress } from "../utils/docs-address";
import { isImportDomainLocked } from "./docs-import/domain-lock";

export class DocsDomainProvisioningError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

/**
 * After this time Cloudflare looks for missing records only every 4 hours, so
 * the scheduled check asks for a new look itself.
 */
const SCHEDULED_RESTART_AFTER_MS = 24 * 60 * 60 * 1000;

interface DocsDomainLifecycleDependencies {
  domainLimitPolicy?: DocsDomainLimitPolicy;
  domainNotifier?: DomainNotifier;
  analytics?: ProductAnalytics;
  isDomainLocked?: (projectId: string) => Promise<boolean>;
}

export class DocsDomainLifecycleService {
  private readonly domains: DocsDomainsRepository;
  private readonly customHostnames: CloudflareCustomHostnamesClient | null;
  private readonly customHostnamesConfigurationError: DocsDomainProvisioningError | null;
  private readonly customDomainCnameTarget: string | null;
  private readonly routingProbe: DocsDomainRoutingProbe;
  private readonly domainLimitPolicy: DocsDomainLimitPolicy;
  private readonly domainNotifier: DomainNotifier;
  private readonly analytics: ProductAnalytics;
  private readonly officialDocsProjectId: string | undefined;
  private readonly isDomainLocked: (projectId: string) => Promise<boolean>;

  constructor(env: Env, dependencies: DocsDomainLifecycleDependencies = {}) {
    this.domains = new DocsDomainsRepository(env);
    this.officialDocsProjectId = env.DOXA_OFFICIAL_DOCS_PROJECT_ID;
    const customHostnames = createCustomHostnamesClient(env);
    this.customHostnames = customHostnames.client;
    this.customHostnamesConfigurationError = customHostnames.configurationError;
    this.customDomainCnameTarget = normalizeOptionalHostname(env.DOCS_CUSTOM_DOMAIN_CNAME_TARGET);
    this.routingProbe = createDocsDomainRoutingProbe();
    this.domainLimitPolicy = dependencies.domainLimitPolicy ?? planSeamsFromEnv(env).docsDomainLimit;
    this.domainNotifier = dependencies.domainNotifier ?? domainNotifierFromEnv(env);
    this.analytics = dependencies.analytics ?? productAnalyticsOf(env);
    this.isDomainLocked =
      dependencies.isDomainLocked ?? ((projectId) => isImportDomainLocked(env, projectId));
  }

  /** False in an environment without Cloudflare custom hostnames, such as local development. */
  get canCheckCustomDomains(): boolean {
    return this.customHostnames !== null;
  }

  async listForProject(input: { userId: string; projectId: string }): Promise<DocsDomainCollectionDto | null> {
    const domains = await this.domains.listForProject(input);
    if (!domains) return null;

    const customDomainLimit = await this.domainLimitPolicy.getLimit(input);
    return {
      domains: await this.withDnsRecords(input.projectId, domains),
      customDomainLimit,
    };
  }

  /**
   * Connects an address that the customer typed: a hostname, or a path on one
   * (`example.com/docs`). Both use one custom domain of the plan.
   */
  async createCustomDomain(input: {
    userId: string;
    projectId: string;
    hostname: string;
    docsBaseDomain?: string;
    /** `txt` prepares the certificate before the CNAME record changes. */
    certificateMethod?: DocsDomainCertificateMethod;
  }): Promise<DocsDomainDto> {
    const address = parseDocsAddress(input.hostname);
    if (!address) throw new CreateCustomDocsDomainError("invalid_hostname");

    const customDomainLimit = await this.domainLimitPolicy.getLimit(input);
    if (address.basePath !== null) {
      // A subpath has no DNS record and no certificate here. The customer adds
      // the proxy rule next, and then the route check connects it.
      return this.domains.createSubpath({
        userId: input.userId,
        projectId: input.projectId,
        docsBaseDomain: input.docsBaseDomain,
        hostname: address.hostname,
        basePath: address.basePath,
        customDomainLimit,
      });
    }

    const domain = await this.domains.createCustomDomain({
      ...input,
      officialDocsProjectId: this.officialDocsProjectId,
      customDomainLimit,
    });
    if (this.customHostnamesConfigurationError) {
      await this.domains.deleteForProject({
        userId: input.userId,
        projectId: input.projectId,
        domainId: domain.id,
      });
      throw this.customHostnamesConfigurationError;
    }

    if (!this.customHostnames) return this.withDnsRecord(domain);

    try {
      const provisioning = await this.customHostnames.create(
        domain.hostname,
        input.certificateMethod ?? null,
      );
      const routing = await this.checkRoutingIfReady(domain, provisioning);
      return await this.applyProvisioningOrThrow({
        userId: input.userId,
        projectId: input.projectId,
        domainId: domain.id,
        provisioning,
        routing,
      });
    } catch (err) {
      await this.domains.deleteForProject({
        userId: input.userId,
        projectId: input.projectId,
        domainId: domain.id,
      });
      throw toDocsDomainProvisioningError(err);
    }
  }

  async refreshForProject(input: {
    userId: string;
    projectId: string;
    domainId: string;
    /** A person or an agent asks, probably after a DNS change: look for the records now. */
    isRequested?: boolean;
  }): Promise<DocsDomainDto | null> {
    const domain = await this.domains.getForProject(input);
    if (!domain) return null;
    if (domain.publicUrl !== null) {
      const refreshed = await this.refreshSubpath(input, domain, domain.publicUrl);
      await this.reportCheck(input, domain, refreshed);
      return refreshed;
    }
    if (!domain.provider || !domain.providerHostnameId) return this.withDnsRecord(domain);

    if (this.customHostnamesConfigurationError) throw this.customHostnamesConfigurationError;
    if (!this.customHostnames) throw createMissingCloudflareConfigError();

    const provisioning = await this.readProvisioning(
      this.customHostnames,
      domain,
      domain.providerHostnameId,
      input.isRequested ?? false,
    );
    const routing = await this.checkRoutingIfReady(domain, provisioning);
    const refreshed = await this.applyProvisioningOrThrow({
      userId: input.userId,
      projectId: input.projectId,
      domainId: domain.id,
      provisioning,
      routing,
    });
    await this.reportCheck(input, domain, refreshed);
    return refreshed;
  }

  /** Reads the state at Cloudflare. For a prepared certificate it can also start a new look for the records. */
  private async readProvisioning(
    customHostnames: CloudflareCustomHostnamesClient,
    domain: DocsDomainDto,
    providerHostnameId: string,
    isRequested: boolean,
  ): Promise<DocsDomainProvisioningState> {
    const certificateMethod = domain.certificateMethod ?? null;
    const current = await customHostnames.get(providerHostnameId, certificateMethod);
    // A ready certificate with a waiting hostname means that Cloudflare must
    // see the CNAME change itself. Until it does, visitors get an error.
    const isDue =
      isRequested ||
      current.providerSslStatus === "active" ||
      Date.now() - Date.parse(domain.createdAt) >= SCHEDULED_RESTART_AFTER_MS;
    if (certificateMethod !== "txt" || !isDue || !canRestartValidation(current)) return current;

    try {
      return await customHostnames.restartValidation(providerHostnameId, certificateMethod);
    } catch (err) {
      // The state that Cloudflare just gave is still correct.
      console.warn("Docs domain validation restart failed.", toSafeErrorLog(err));
      return current;
    }
  }

  private async refreshSubpath(
    input: { userId: string; projectId: string; domainId: string },
    domain: DocsDomainDto,
    publicUrl: string,
  ): Promise<DocsDomainDto> {
    const routing = await this.routingProbe.checkSubpath({
      publicUrl,
      proxyHostname: domain.hostname,
    });
    return requireUpdatedDomain(
      await this.domains.applySubpathCheck({ ...input, routing }),
    );
  }

  private async reportCheck(
    input: { userId: string; projectId: string },
    before: DocsDomainDto,
    after: DocsDomainDto,
  ): Promise<void> {
    await this.notifyOutcomeChange(input.projectId, before, after);
    this.reportVerified(input, before, after);
  }

  /**
   * `custom_domain_verified` when a refresh first sees the domain verified.
   * The DNS host is a public DNS lookup, so it is not sent here.
   */
  private reportVerified(input: { userId: string; projectId: string }, before: DocsDomainDto, after: DocsDomainDto): void {
    if (!isCustomerDocsDomainKind(after.kind) || before.verificationStatus === "verified" || after.verificationStatus !== "verified") return;
    this.analytics.capture({ name: "custom_domain_verified", distinctId: input.userId, properties: {}, groups: { project: input.projectId } });
  }

  /** Emails the domain managers when the setup ends: live or failed. */
  private async notifyOutcomeChange(projectId: string, before: DocsDomainDto, after: DocsDomainDto): Promise<void> {
    const status = setupOutcome(after);
    if (status === null || status === setupOutcome(before)) return;
    await this.domainNotifier.statusChanged({
      projectId,
      domainId: after.id,
      hostname: docsDomainAddress(after),
      status,
      failureReason: after.verificationError,
      changedAt: new Date(),
    });
  }

  async deleteForProject(input: { userId: string; projectId: string; domainId: string }): Promise<boolean> {
    const domain = await this.domains.getForProject(input);
    if (!domain) return false;
    if (!isCustomerDocsDomainKind(domain.kind)) {
      throw new DocsDomainProvisioningError("Doxa-managed domains cannot be deleted.", 400);
    }

    if (domain.provider === "cloudflare" && domain.providerHostnameId) {
      if (this.customHostnamesConfigurationError) throw this.customHostnamesConfigurationError;
      if (!this.customHostnames) throw createMissingCloudflareConfigError();

      try {
        await this.customHostnames.delete(domain.providerHostnameId);
      } catch (err) {
        throw toDocsDomainProvisioningError(err);
      }
    }

    return this.domains.deleteForProject(input);
  }

  /**
   * Removes every Cloudflare custom hostname of a project before the project
   * is deleted. The domain rows stay: the project delete removes them.
   */
  async releaseCustomHostnamesForProject(input: { userId: string; projectId: string }): Promise<void> {
    const domains = (await this.domains.listForProject(input)) ?? [];
    const provisioned = domains.filter(
      (domain) => domain.provider === "cloudflare" && domain.providerHostnameId,
    );
    if (provisioned.length === 0) return;

    if (this.customHostnamesConfigurationError) throw this.customHostnamesConfigurationError;
    if (!this.customHostnames) throw createMissingCloudflareConfigError();

    for (const domain of provisioned) {
      try {
        await this.customHostnames.delete(domain.providerHostnameId as string);
      } catch (err) {
        throw toDocsDomainProvisioningError(err);
      }
    }
  }

  private async applyProvisioningOrThrow(input: {
    userId: string;
    projectId: string;
    domainId: string;
    provisioning: DocsDomainProvisioningState;
    routing: DocsDomainRoutingState;
  }): Promise<DocsDomainDto> {
    return this.withDnsRecord(
      requireUpdatedDomain(
        await this.domains.applyProvisioning({ ...input, status: "active" }),
      ),
    );
  }

  private async checkRoutingIfReady(
    domain: DocsDomainDto,
    provisioning: DocsDomainProvisioningState,
  ): Promise<DocsDomainRoutingState> {
    if (provisioning.verificationStatus !== "verified") {
      return createPendingDocsDomainRoutingState();
    }

    const routing = await this.routingProbe.check(domain.hostname);
    // The hostname still opens the old site until its CNAME record changes.
    // So a prepared domain fails only after a check passed once.
    const isBeforeDnsChange =
      preparesCertificateFirst(domain) && domain.routingStatus === "pending";
    return isBeforeDnsChange && routing.status === "failed"
      ? { ...createPendingDocsDomainRoutingState(), checkedAt: routing.checkedAt }
      : routing;
  }

  private async withDnsRecord(domain: DocsDomainDto): Promise<DocsDomainDto> {
    const [withRecord] = await this.withDnsRecords(domain.projectId, [domain]);
    return withRecord!;
  }

  private async withDnsRecords(projectId: string, domains: DocsDomainDto[]): Promise<DocsDomainDto[]> {
    const isLocked =
      this.customDomainCnameTarget !== null &&
      domains.some(isBeforeCnameChange) &&
      (await this.isDomainLocked(projectId));
    return domains.map((domain) =>
      isLocked && isBeforeCnameChange(domain)
        ? { ...domain, dnsRecord: null, dnsLocked: true }
        : this.withCnameRecord(domain),
    );
  }

  private withCnameRecord(domain: DocsDomainDto): DocsDomainDto {
    if (domain.kind !== "custom_domain" || !this.customDomainCnameTarget) {
      return {
        ...domain,
        dnsRecord: null,
      };
    }

    return {
      ...domain,
      dnsRecord: {
        type: "CNAME",
        name: domain.hostname,
        target: this.customDomainCnameTarget,
        proxyStatus: "dns_only",
      },
    };
  }
}

/**
 * The end of a setup, for the email. A prepared certificate is not the end:
 * the domain is live only after its CNAME record changed.
 */
function setupOutcome(domain: DocsDomainDto): "active" | "failed" | null {
  if (domain.verificationStatus === "failed") return "failed";
  if (domain.verificationStatus !== "verified" || waitsForDnsChange(domain)) return null;
  return "active";
}

/** False for a domain whose CNAME record already points to Doxa: a lock there would only hide the fix. */
function isBeforeCnameChange(domain: DocsDomainDto): boolean {
  return (
    domain.kind === "custom_domain" &&
    (domain.verificationStatus !== "verified" || waitsForDnsChange(domain))
  );
}

/**
 * True while Cloudflare waits for a DNS record. It is false while the
 * certificate is being issued, and also for one-time TXT values: a restart can
 * replace the value that the customer just added.
 */
function canRestartValidation(state: DocsDomainProvisioningState): boolean {
  if (state.providerSslStatus === "active") return state.providerStatus !== "active";
  if (state.providerSslStatus === "validation_timed_out") return true;
  return (
    state.providerSslStatus === "pending_validation" &&
    state.sslValidationRecords.some((record) => record.cname)
  );
}

/** The row can be deleted while a check runs. */
function requireUpdatedDomain(domain: DocsDomainDto | null): DocsDomainDto {
  if (domain) return domain;
  throw new DocsDomainProvisioningError("The docs domain was deleted during the check.", 404);
}

export function getDocsDomainProvisioningStatus(err: DocsDomainProvisioningError): number {
  return err.status;
}

/**
 * SEC-032: the message goes to the dashboard and to agents, so it is one of
 * a fixed set. Cloudflare's own error text and any other error's text stay
 * in the server log only.
 */
function toDocsDomainProvisioningError(err: unknown): DocsDomainProvisioningError {
  if (err instanceof DocsDomainProvisioningError) return err;
  if (err instanceof CreateCustomDocsDomainError) throw err;
  console.error("Docs domain provisioning failed.", toSafeErrorLog(err));
  if (err instanceof CloudflareCustomHostnameError) {
    const status = err.status ?? 502;
    return new DocsDomainProvisioningError(providerErrorMessage(status), status);
  }
  return new DocsDomainProvisioningError(GENERIC_PROVISIONING_MESSAGE);
}

const GENERIC_PROVISIONING_MESSAGE = "Docs domain provisioning failed. Try again later.";

function providerErrorMessage(status: number): string {
  if (status === 409) return "This hostname is already in use on Cloudflare.";
  if (status === 400 || status === 422) {
    return "Cloudflare could not use this hostname. Check the hostname and its DNS record.";
  }
  if (status === 429) return "Cloudflare is limiting hostname changes. Try again in a few minutes.";
  if (status === 504) return "Cloudflare did not answer in time. Try again later.";
  if (status === 401 || status === 403 || status === 503) {
    return "Doxa cannot manage custom hostnames right now. Try again later.";
  }
  return GENERIC_PROVISIONING_MESSAGE;
}

function createCustomHostnamesClient(env: Env): {
  client: CloudflareCustomHostnamesClient | null;
  configurationError: DocsDomainProvisioningError | null;
} {
  try {
    return {
      client: createCloudflareCustomHostnamesClient({
        apiToken: env.CLOUDFLARE_API_TOKEN,
        zoneId: env.CLOUDFLARE_ZONE_ID,
        sslMethod: env.CLOUDFLARE_CUSTOM_HOSTNAME_SSL_METHOD,
        minTlsVersion: env.CLOUDFLARE_CUSTOM_HOSTNAME_MIN_TLS_VERSION,
      }),
      configurationError: null,
    };
  } catch (err) {
    return {
      client: null,
      configurationError: toDocsDomainProvisioningError(err),
    };
  }
}

function createMissingCloudflareConfigError(): DocsDomainProvisioningError {
  return new DocsDomainProvisioningError(
    "Cloudflare custom hostname provisioning is not configured for this environment.",
    503,
  );
}

function normalizeOptionalHostname(hostname: string | undefined): string | null {
  const normalizedHostname = hostname?.trim().toLowerCase().replace(/\.$/, "");
  return normalizedHostname ? normalizedHostname : null;
}
