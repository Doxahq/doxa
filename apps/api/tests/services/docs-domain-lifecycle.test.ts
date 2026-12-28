import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { DocsDomainDto } from "@doxahq/contracts";
import type { DocsDomainProvisioningState } from "../../src/repositories/docs-domains";
import type { DocsDomainRoutingState } from "../../src/services/docs-domain-routing";
import { recordingProductAnalytics } from "../support/recording-product-analytics";

const mocks = vi.hoisted(() => ({
  repository: {
    listForProject: vi.fn(),
    createCustomDomain: vi.fn(),
    createSubpath: vi.fn(),
    applySubpathCheck: vi.fn(),
    getForProject: vi.fn(),
    applyProvisioning: vi.fn(),
    deleteForProject: vi.fn(),
  },
  customHostnames: {
    create: vi.fn(),
    get: vi.fn(),
    restartValidation: vi.fn(),
    delete: vi.fn(),
  },
  routingProbe: {
    check: vi.fn(),
    checkSubpath: vi.fn(),
  },
  createCloudflareCustomHostnamesClient: vi.fn(),
  createDocsDomainRoutingProbe: vi.fn(),
  isImportDomainLocked: vi.fn(async () => false),
}));

vi.mock("../../src/services/docs-import/domain-lock", () => ({
  isImportDomainLocked: mocks.isImportDomainLocked,
}));

vi.mock("../../src/repositories/docs-domains", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("../../src/repositories/docs-domains")
    >();
  return {
    ...actual,
    DocsDomainsRepository: vi.fn(() => mocks.repository),
  };
});

vi.mock(
  "../../src/services/cloudflare-custom-hostnames",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("../../src/services/cloudflare-custom-hostnames")
      >();
    return {
      ...actual,
      createCloudflareCustomHostnamesClient:
        mocks.createCloudflareCustomHostnamesClient,
    };
  },
);

vi.mock("../../src/services/docs-domain-routing", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("../../src/services/docs-domain-routing")
    >();
  return {
    ...actual,
    createDocsDomainRoutingProbe: mocks.createDocsDomainRoutingProbe,
  };
});

const { DocsDomainLifecycleService, DocsDomainProvisioningError } =
  await import("../../src/services/docs-domain-lifecycle");
const { CloudflareCustomHostnameError } = await import("../../src/services/cloudflare-custom-hostnames");

describe("DocsDomainLifecycleService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.repository.createCustomDomain.mockResolvedValue(createDomain());
    mocks.repository.getForProject.mockResolvedValue(
      createDomain({
        provider: "cloudflare",
        providerHostnameId: "hostname-1",
      }),
    );
    mocks.repository.applyProvisioning.mockResolvedValue(
      createDomain({
        status: "active",
        provider: "cloudflare",
        providerHostnameId: "hostname-1",
      }),
    );
    mocks.repository.deleteForProject.mockResolvedValue(true);
    mocks.customHostnames.create.mockResolvedValue(createProvisioning());
    mocks.customHostnames.get.mockResolvedValue(
      createProvisioning({ verificationStatus: "verified" }),
    );
    mocks.customHostnames.delete.mockResolvedValue(undefined);
    mocks.routingProbe.check.mockResolvedValue(createRoutingCheck());
    mocks.createCloudflareCustomHostnamesClient.mockReturnValue(null);
    mocks.createDocsDomainRoutingProbe.mockReturnValue(mocks.routingProbe);
  });

  test("creates local pending domains when Cloudflare provisioning is not configured", async () => {
    const service = new DocsDomainLifecycleService(createEnv());

    await expect(
      service.createCustomDomain({
        userId: "user-1",
        projectId: "project-1",
        hostname: "docs.example.com",
        docsBaseDomain: "doxa.so",
      }),
    ).resolves.toEqual(createDomain());
    expect(mocks.customHostnames.create).not.toHaveBeenCalled();
    expect(mocks.repository.applyProvisioning).not.toHaveBeenCalled();
  });

  test("adds the configured CNAME target to custom domain responses", async () => {
    mocks.repository.listForProject.mockResolvedValue([createDomain()]);
    const service = new DocsDomainLifecycleService(
      createEnv({
        DOCS_CUSTOM_DOMAIN_CNAME_TARGET: "Cname.Doxa.Page.",
      }),
    );

    await expect(
      service.listForProject({
        userId: "user-1",
        projectId: "project-1",
      }),
    ).resolves.toEqual({
      domains: [
        createDomain({
          dnsRecord: {
            type: "CNAME",
            name: "docs.example.com",
            target: "cname.doxa.page",
            proxyStatus: "dns_only",
          },
        }),
      ],
      customDomainLimit: 1,
    });
  });

  test("resolves the custom domain limit through an injectable policy", async () => {
    const domainLimitPolicy = {
      getLimit: vi.fn().mockResolvedValue(3),
    };
    mocks.repository.listForProject.mockResolvedValue([]);
    const service = new DocsDomainLifecycleService(createEnv(), {
      domainLimitPolicy,
    });

    await expect(
      service.listForProject({
        userId: "user-1",
        projectId: "project-1",
      }),
    ).resolves.toEqual({
      domains: [],
      customDomainLimit: 3,
    });
    expect(domainLimitPolicy.getLimit).toHaveBeenCalledWith({
      userId: "user-1",
      projectId: "project-1",
    });
  });

  test("passes the resolved limit to the atomic domain create", async () => {
    const domainLimitPolicy = {
      getLimit: vi.fn().mockResolvedValue(2),
    };
    const service = new DocsDomainLifecycleService(createEnv(), {
      domainLimitPolicy,
    });

    await service.createCustomDomain({
      userId: "user-1",
      projectId: "project-1",
      hostname: "docs.example.com",
      docsBaseDomain: "doxa.page",
    });

    expect(mocks.repository.createCustomDomain).toHaveBeenCalledWith({
      userId: "user-1",
      projectId: "project-1",
      hostname: "docs.example.com",
      docsBaseDomain: "doxa.page",
      customDomainLimit: 2,
    });
  });

  test("does not add CNAME setup records to Doxa subdomains", async () => {
    mocks.repository.listForProject.mockResolvedValue([
      createDomain({
        hostname: "project.doxa.page",
        kind: "doxa_subdomain",
      }),
    ]);
    const service = new DocsDomainLifecycleService(
      createEnv({
        DOCS_CUSTOM_DOMAIN_CNAME_TARGET: "cname.doxa.page",
      }),
    );

    await expect(
      service.listForProject({
        userId: "user-1",
        projectId: "project-1",
      }),
    ).resolves.toEqual({
      domains: [
        createDomain({
          hostname: "project.doxa.page",
          kind: "doxa_subdomain",
          dnsRecord: null,
        }),
      ],
      customDomainLimit: 1,
    });
  });

  test("applies Cloudflare provisioning metadata after custom hostname creation", async () => {
    mocks.createCloudflareCustomHostnamesClient.mockReturnValue(
      mocks.customHostnames,
    );
    const service = new DocsDomainLifecycleService(createEnv());

    await service.createCustomDomain({
      userId: "user-1",
      projectId: "project-1",
      hostname: "docs.example.com",
    });

    expect(mocks.customHostnames.create).toHaveBeenCalledWith(
      "docs.example.com",
      null,
    );
    expect(mocks.repository.applyProvisioning).toHaveBeenCalledWith({
      userId: "user-1",
      projectId: "project-1",
      domainId: "domain-1",
      status: "active",
      provisioning: createProvisioning(),
      routing: {
        status: "pending",
        httpStatus: null,
        error: null,
        checkedAt: null,
      },
    });
  });

  test("rolls back local domain records when provider creation fails", async () => {
    mocks.createCloudflareCustomHostnamesClient.mockReturnValue(
      mocks.customHostnames,
    );
    mocks.customHostnames.create.mockRejectedValue(
      new Error("provider unavailable"),
    );
    const service = new DocsDomainLifecycleService(createEnv());

    await expect(
      service.createCustomDomain({
        userId: "user-1",
        projectId: "project-1",
        hostname: "docs.example.com",
      }),
      // SECURITY REGRESSION GUARDRAIL (SEC-032): provider text never reaches the caller.
    ).rejects.toThrow("Docs domain provisioning failed. Try again later.");
    expect(mocks.repository.deleteForProject).toHaveBeenCalledWith({
      userId: "user-1",
      projectId: "project-1",
      domainId: "domain-1",
    });
  });

  // SECURITY REGRESSION GUARDRAIL (SEC-032): Cloudflare's own text stays in the log.
  test.each([
    [409, "This hostname is already in use on Cloudflare."],
    [400, "Cloudflare could not use this hostname. Check the hostname and its DNS record."],
    [429, "Cloudflare is limiting hostname changes. Try again in a few minutes."],
    [500, "Docs domain provisioning failed. Try again later."],
  ])("maps a Cloudflare %i error to a fixed message", async (status, message) => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.createCloudflareCustomHostnamesClient.mockReturnValue(mocks.customHostnames);
    mocks.customHostnames.create.mockRejectedValue(
      new CloudflareCustomHostnameError("zone 0123abcd internal detail: account token scope", status),
    );
    const service = new DocsDomainLifecycleService(createEnv());

    const creation = service.createCustomDomain({
      userId: "user-1",
      projectId: "project-1",
      hostname: "docs.example.com",
    });

    await expect(creation).rejects.toThrow(message);
    await expect(creation).rejects.not.toThrow("internal detail");
  });

  test("reads current provider status without restarting validation", async () => {
    mocks.createCloudflareCustomHostnamesClient.mockReturnValue(
      mocks.customHostnames,
    );
    mocks.customHostnames.get.mockResolvedValue(
      createProvisioning({
        providerStatus: "active",
        providerSslStatus: "active",
        verificationStatus: "verified",
      }),
    );
    const service = new DocsDomainLifecycleService(createEnv());

    await service.refreshForProject({
      userId: "user-1",
      projectId: "project-1",
      domainId: "domain-1",
    });

    expect(mocks.customHostnames.get).toHaveBeenCalledWith("hostname-1", null);
    expect(mocks.customHostnames.restartValidation).not.toHaveBeenCalled();
    expect(mocks.routingProbe.check).toHaveBeenCalledWith("docs.example.com");
    expect(mocks.repository.applyProvisioning).toHaveBeenCalledWith({
      userId: "user-1",
      projectId: "project-1",
      domainId: "domain-1",
      status: "active",
      provisioning: createProvisioning({
        providerStatus: "active",
        providerSslStatus: "active",
        verificationStatus: "verified",
      }),
      routing: createRoutingCheck(),
    });
  });

  test("emails the domain managers once verification ends", async () => {
    mocks.createCloudflareCustomHostnamesClient.mockReturnValue(mocks.customHostnames);
    mocks.repository.getForProject.mockResolvedValue(
      createDomain({ provider: "cloudflare", providerHostnameId: "hostname-1", verificationStatus: "pending" }),
    );
    mocks.repository.applyProvisioning.mockResolvedValue(
      createDomain({ status: "active", provider: "cloudflare", providerHostnameId: "hostname-1", verificationStatus: "verified" }),
    );
    const domainNotifier = { statusChanged: vi.fn(async () => undefined) };
    const service = new DocsDomainLifecycleService(createEnv(), { domainNotifier });

    await service.refreshForProject({ userId: "user-1", projectId: "project-1", domainId: "domain-1" });

    expect(domainNotifier.statusChanged).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: "project-1", hostname: "docs.example.com", status: "active" }),
    );
  });

  test("reports custom_domain_verified once, when a refresh first sees the domain verified", async () => {
    mocks.createCloudflareCustomHostnamesClient.mockReturnValue(mocks.customHostnames);
    const verified = createDomain({ status: "active", provider: "cloudflare", providerHostnameId: "hostname-1", verificationStatus: "verified" });
    mocks.repository.getForProject.mockResolvedValueOnce(
      createDomain({ provider: "cloudflare", providerHostnameId: "hostname-1", verificationStatus: "pending" }),
    );
    mocks.repository.getForProject.mockResolvedValueOnce(verified);
    mocks.repository.applyProvisioning.mockResolvedValue(verified);
    const recording = recordingProductAnalytics();
    const service = new DocsDomainLifecycleService(createEnv(), {
      domainNotifier: { statusChanged: vi.fn(async () => undefined) },
      analytics: recording.analytics,
    });

    await service.refreshForProject({ userId: "user-1", projectId: "project-1", domainId: "domain-1" });
    await service.refreshForProject({ userId: "user-1", projectId: "project-1", domainId: "domain-1" });

    expect(await recording.events()).toEqual([
      { kind: "event", event: "custom_domain_verified", distinctId: "user-1", properties: {}, groups: { project: "project-1" } },
    ]);
  });

  test("sends nothing when the verification status does not change", async () => {
    mocks.createCloudflareCustomHostnamesClient.mockReturnValue(mocks.customHostnames);
    mocks.repository.getForProject.mockResolvedValue(
      createDomain({ provider: "cloudflare", providerHostnameId: "hostname-1", verificationStatus: "verified" }),
    );
    mocks.repository.applyProvisioning.mockResolvedValue(
      createDomain({ status: "active", provider: "cloudflare", providerHostnameId: "hostname-1", verificationStatus: "verified" }),
    );
    const domainNotifier = { statusChanged: vi.fn(async () => undefined) };
    const service = new DocsDomainLifecycleService(createEnv(), { domainNotifier });

    await service.refreshForProject({ userId: "user-1", projectId: "project-1", domainId: "domain-1" });

    expect(domainNotifier.statusChanged).not.toHaveBeenCalled();
  });

  test("deletes provider hostnames before deleting local domain records", async () => {
    mocks.createCloudflareCustomHostnamesClient.mockReturnValue(
      mocks.customHostnames,
    );
    const service = new DocsDomainLifecycleService(createEnv());

    await expect(
      service.deleteForProject({
        userId: "user-1",
        projectId: "project-1",
        domainId: "domain-1",
      }),
    ).resolves.toBe(true);
    expect(mocks.customHostnames.delete).toHaveBeenCalledWith("hostname-1");
    expect(mocks.repository.deleteForProject).toHaveBeenCalledWith({
      userId: "user-1",
      projectId: "project-1",
      domainId: "domain-1",
    });
  });

  test("does not delete Doxa-managed domains", async () => {
    mocks.repository.getForProject.mockResolvedValue(
      createDomain({
        hostname: "flagforge.doxa.page",
        kind: "doxa_subdomain",
      }),
    );
    const service = new DocsDomainLifecycleService(createEnv());

    await expect(
      service.deleteForProject({
        userId: "user-1",
        projectId: "project-1",
        domainId: "domain-1",
      }),
    ).rejects.toThrow("Doxa-managed domains cannot be deleted.");
    expect(mocks.customHostnames.delete).not.toHaveBeenCalled();
    expect(mocks.repository.deleteForProject).not.toHaveBeenCalled();
  });

  test("keeps the local record when provider deletion fails", async () => {
    mocks.createCloudflareCustomHostnamesClient.mockReturnValue(
      mocks.customHostnames,
    );
    mocks.customHostnames.delete.mockRejectedValue(
      new Error("provider unavailable"),
    );
    const service = new DocsDomainLifecycleService(createEnv());

    const deletion = service.deleteForProject({
        userId: "user-1",
        projectId: "project-1",
        domainId: "domain-1",
      });

    await expect(deletion).rejects.toThrow("Docs domain provisioning failed. Try again later.");
    await expect(deletion).rejects.toBeInstanceOf(DocsDomainProvisioningError);
    expect(mocks.repository.deleteForProject).not.toHaveBeenCalled();
  });
});

describe("a certificate that is ready before the DNS change", () => {
  const ids = { userId: "user-1", projectId: "project-1", domainId: "domain-1" };
  const NOW = new Date("2026-12-24T12:00:00.000Z");
  const FAILED_ROUTING: DocsDomainRoutingState = {
    status: "failed",
    httpStatus: 404,
    error: "The hostname responded without the Doxa documentation renderer health response.",
    checkedAt: NOW,
  };
  const DELEGATION = {
    status: "pending",
    txtName: null,
    txtValue: null,
    httpUrl: null,
    httpBody: null,
    cname: "_acme-challenge.docs.example.com",
    cnameTarget: "docs.example.com.0123abcd.dcv.cloudflare.com",
  };
  const prepared = (overrides: Partial<DocsDomainDto> = {}) =>
    createDomain({
      status: "active",
      provider: "cloudflare",
      providerHostnameId: "hostname-1",
      certificateMethod: "txt",
      createdAt: "2026-12-24T11:00:00.000Z",
      ...overrides,
    });
  const waiting = createProvisioning({ sslValidationRecords: [DELEGATION] });
  const issued = createProvisioning({
    providerStatus: "active",
    providerSslStatus: "active",
    verificationStatus: "verified",
  });

  /** The stored domain, as the check leaves it. */
  function setup(before: DocsDomainDto, options: { isDomainLocked?: (projectId: string) => Promise<boolean> } = {}) {
    mocks.repository.getForProject.mockResolvedValue(before);
    mocks.repository.applyProvisioning.mockImplementation(
      async ({ provisioning, routing }: { provisioning: DocsDomainProvisioningState; routing: DocsDomainRoutingState }) => ({
        ...before,
        verificationStatus: provisioning.verificationStatus,
        providerStatus: provisioning.providerStatus,
        providerSslStatus: provisioning.providerSslStatus,
        routingStatus: routing.status,
        routingError: routing.error,
      }),
    );
    const statusChanged = vi.fn(async (_change: unknown) => undefined);
    const service = new DocsDomainLifecycleService(
      createEnv({ DOCS_CUSTOM_DOMAIN_CNAME_TARGET: "cname.doxa.page" }),
      { domainNotifier: { statusChanged }, ...options },
    );
    return { service, statusChanged };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    mocks.isImportDomainLocked.mockResolvedValue(false);
    mocks.createCloudflareCustomHostnamesClient.mockReturnValue(mocks.customHostnames);
    mocks.createDocsDomainRoutingProbe.mockReturnValue(mocks.routingProbe);
    mocks.routingProbe.check.mockResolvedValue(FAILED_ROUTING);
    mocks.customHostnames.get.mockResolvedValue(issued);
    mocks.customHostnames.restartValidation.mockResolvedValue(waiting);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test("stores the method and sends it to Cloudflare for this domain only", async () => {
    mocks.repository.createCustomDomain.mockResolvedValue(prepared());
    mocks.customHostnames.create.mockResolvedValue(waiting);
    const { service } = setup(prepared());

    await service.createCustomDomain({
      userId: "user-1",
      projectId: "project-1",
      hostname: "docs.example.com",
      certificateMethod: "txt",
    });

    expect(mocks.repository.createCustomDomain).toHaveBeenCalledWith(
      expect.objectContaining({ certificateMethod: "txt" }),
    );
    expect(mocks.customHostnames.create).toHaveBeenCalledWith("docs.example.com", "txt");
  });

  test("a failed route check before the DNS change is not a failure, and sends no email", async () => {
    const { service, statusChanged } = setup(prepared());

    const domain = await service.refreshForProject(ids);

    expect(domain).toMatchObject({
      verificationStatus: "verified",
      routingStatus: "pending",
      routingError: null,
      dnsRecord: { target: "cname.doxa.page" },
    });
    expect(statusChanged).not.toHaveBeenCalled();
  });

  test("the email goes out when the address first reaches Doxa", async () => {
    mocks.routingProbe.check.mockResolvedValue(createRoutingCheck());
    const { service, statusChanged } = setup(prepared({ verificationStatus: "verified" }));

    await service.refreshForProject(ids);

    expect(statusChanged.mock.calls).toEqual([[expect.objectContaining({ status: "active" })]]);
  });

  test("a failure after the move is a real one, and its recovery sends no second email", async () => {
    const live = setup(prepared({ verificationStatus: "verified", routingStatus: "healthy" }));
    await expect(live.service.refreshForProject(ids)).resolves.toMatchObject({
      routingStatus: "failed",
      routingError: FAILED_ROUTING.error,
    });

    mocks.routingProbe.check.mockResolvedValue(createRoutingCheck());
    const broken = setup(prepared({ verificationStatus: "verified", routingStatus: "failed" }));
    await broken.service.refreshForProject(ids);

    expect(live.statusChanged).not.toHaveBeenCalled();
    expect(broken.statusChanged).not.toHaveBeenCalled();
  });

  test.each([
    ["a person asks", waiting, "2026-12-24T11:00:00.000Z", true, 1],
    ["the cron checks a new domain", waiting, "2026-12-24T11:00:00.000Z", false, 0],
    ["the cron checks a domain older than a day", waiting, "2026-12-22T11:00:00.000Z", false, 1],
    [
      "only the hostname waits, as for a zone on Cloudflare",
      { ...waiting, providerSslStatus: "active" },
      "2026-12-24T11:00:00.000Z",
      false,
      1,
    ],
    ["the certificate is being issued", { ...waiting, providerSslStatus: "pending_issuance" }, "2026-12-24T11:00:00.000Z", true, 0],
    [
      "a restart would replace a TXT value that the customer added",
      createProvisioning(),
      "2026-12-24T11:00:00.000Z",
      true,
      0,
    ],
    ["everything is active", issued, "2026-12-22T11:00:00.000Z", true, 0],
  ])("restart of the validation when %s", async (_name, state, createdAt, isRequested, restarts) => {
    mocks.customHostnames.get.mockResolvedValue(state);
    const { service } = setup(prepared({ createdAt }));

    await service.refreshForProject({ ...ids, isRequested });

    expect(mocks.customHostnames.restartValidation).toHaveBeenCalledTimes(restarts);
  });

  test("a failed restart keeps the state that Cloudflare gave", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mocks.customHostnames.get.mockResolvedValue(waiting);
    mocks.customHostnames.restartValidation.mockRejectedValue(new CloudflareCustomHostnameError("busy", 429));
    const { service } = setup(prepared());

    await expect(service.refreshForProject({ ...ids, isRequested: true })).resolves.toMatchObject({
      providerSslStatus: "pending_validation",
    });
  });

  test("the lock of an import hides the CNAME target until the move, never after it", async () => {
    const isDomainLocked = vi.fn(async (_projectId: string) => true);
    const { service } = setup(prepared(), { isDomainLocked });
    mocks.repository.listForProject.mockResolvedValue([
      prepared({ verificationStatus: "verified" }),
      createDomain({ id: "domain-2", verificationStatus: "pending" }),
      createDomain({ id: "domain-3", verificationStatus: "verified", routingStatus: "healthy" }),
      prepared({ id: "domain-4", verificationStatus: "verified", routingStatus: "failed" }),
    ]);

    const collection = await service.listForProject(ids);

    expect(collection?.domains.map(({ id, dnsLocked, dnsRecord }) => [id, dnsLocked ?? false, dnsRecord !== null])).toEqual([
      ["domain-1", true, false],
      ["domain-2", true, false],
      ["domain-3", false, true],
      ["domain-4", false, true],
    ]);
    expect(isDomainLocked.mock.calls).toEqual([["project-1"]]);
  });
});

describe("docs on a subpath", () => {
  const ids = { userId: "user-1", projectId: "project-1" };
  const subpath = (overrides: Partial<DocsDomainDto> = {}) =>
    createDomain({
      hostname: "acme--proxy.doxa.page",
      publicUrl: "https://example.com/docs",
      kind: "subpath",
      status: "active",
      ...overrides,
    });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.createCloudflareCustomHostnamesClient.mockReturnValue(mocks.customHostnames);
    mocks.createDocsDomainRoutingProbe.mockReturnValue(mocks.routingProbe);
    mocks.repository.createSubpath.mockResolvedValue(subpath());
    mocks.repository.getForProject.mockResolvedValue(subpath());
    mocks.repository.deleteForProject.mockResolvedValue(true);
    mocks.routingProbe.checkSubpath.mockResolvedValue(createRoutingCheck());
  });

  test("an address with a path never reaches Cloudflare, and uses the domain limit", async () => {
    const service = new DocsDomainLifecycleService(createEnv(), {
      domainLimitPolicy: { getLimit: vi.fn().mockResolvedValue(1) },
    });

    await service.createCustomDomain({ ...ids, hostname: "https://example.com/docs/", docsBaseDomain: "doxa.page" });

    expect(mocks.repository.createSubpath).toHaveBeenCalledWith({
      ...ids,
      hostname: "example.com",
      basePath: "/docs",
      docsBaseDomain: "doxa.page",
      customDomainLimit: 1,
    });
    expect(mocks.repository.createCustomDomain).not.toHaveBeenCalled();
    expect(mocks.customHostnames.create).not.toHaveBeenCalled();
  });

  test("a check that passes verifies it, and tells the managers its address", async () => {
    const statusChanged = vi.fn();
    mocks.repository.applySubpathCheck.mockResolvedValue(
      subpath({ verificationStatus: "verified", routingStatus: "healthy" }),
    );
    const service = new DocsDomainLifecycleService(createEnv(), { domainNotifier: { statusChanged } as never });

    await service.refreshForProject({ ...ids, domainId: "domain-1" });

    expect(mocks.routingProbe.checkSubpath).toHaveBeenCalledWith({
      publicUrl: "https://example.com/docs",
      proxyHostname: "acme--proxy.doxa.page",
    });
    expect(mocks.repository.applySubpathCheck).toHaveBeenCalledWith(
      expect.objectContaining({ domainId: "domain-1", routing: createRoutingCheck() }),
    );
    expect(statusChanged).toHaveBeenCalledWith(
      expect.objectContaining({ hostname: "example.com/docs", status: "active" }),
    );
    expect(mocks.customHostnames.get).not.toHaveBeenCalled();
  });

  test("can be deleted, with no Cloudflare hostname to release", async () => {
    const service = new DocsDomainLifecycleService(createEnv());

    await expect(service.deleteForProject({ ...ids, domainId: "domain-1" })).resolves.toBe(true);
    expect(mocks.customHostnames.delete).not.toHaveBeenCalled();
  });
});

function createEnv(overrides: Record<string, unknown> = {}) {
  return {
    WEB_ORIGIN: "https://doxa.so",
    GENERATION_QUEUE: { send: vi.fn() },
    DOCS_BUCKET: {},
    ...overrides,
  } as never;
}

function createDomain(overrides: Partial<DocsDomainDto> = {}): DocsDomainDto {
  return {
    id: "domain-1",
    projectId: "project-1",
    siteId: "site-1",
    hostname: "docs.example.com",
    publicUrl: null,
    kind: "custom_domain",
    status: "disabled",
    verificationStatus: "pending",
    provider: null,
    providerHostnameId: null,
    providerStatus: null,
    providerSslStatus: null,
    ownershipVerification: null,
    ownershipVerificationHttp: null,
    sslValidationRecords: [],
    dnsRecord: null,
    verificationError: null,
    routingStatus: "pending",
    routingHttpStatus: null,
    routingError: null,
    routingCheckedAt: null,
    createdAt: "2026-06-22T00:00:00.000Z",
    updatedAt: "2026-06-22T00:00:00.000Z",
    ...overrides,
  };
}

function createRoutingCheck(): DocsDomainRoutingState {
  return {
    status: "healthy",
    httpStatus: 307,
    error: null,
    checkedAt: new Date("2026-08-31T10:00:00.000Z"),
  };
}

function createProvisioning(
  overrides: Partial<DocsDomainProvisioningState> = {},
): DocsDomainProvisioningState {
  return {
    provider: "cloudflare",
    providerHostnameId: "hostname-1",
    providerStatus: "pending",
    providerSslStatus: "pending_validation",
    verificationStatus: "pending",
    ownershipVerification: {
      type: "txt",
      name: "_cf-custom-hostname.docs.example.com",
      value: "ownership-token",
    },
    ownershipVerificationHttp: {
      url: "http://docs.example.com/.well-known/cf-custom-hostname-challenge/hostname-1",
      body: "ownership-token",
    },
    sslValidationRecords: [
      {
        status: "pending",
        txtName: "_acme-challenge.docs.example.com",
        txtValue: "ssl-token",
        httpUrl: null,
        httpBody: null,
      },
    ],
    verificationError: null,
    ...overrides,
  };
}
