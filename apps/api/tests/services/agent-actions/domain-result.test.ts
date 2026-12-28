import { describe, expect, test } from "vitest";
import type { DocsDomainDto } from "@doxahq/contracts";
import { agentDomainSchema, toAgentDomain } from "../../../src/services/agent-actions/actions/domain-result";

const domain = (overrides: Partial<DocsDomainDto> = {}): DocsDomainDto => ({
  id: "domain-1",
  projectId: "project-1",
  siteId: "site-1",
  hostname: "docs.example.com",
  publicUrl: null,
  kind: "custom_domain",
  status: "active",
  verificationStatus: "pending",
  provider: "cloudflare",
  providerHostnameId: "hostname-1",
  providerStatus: "pending",
  providerSslStatus: "pending_validation",
  ownershipVerification: { type: "txt", name: "_cf-custom-hostname.docs.example.com", value: "ownership-token" },
  ownershipVerificationHttp: null,
  sslValidationRecords: [
    {
      status: "pending",
      txtName: null,
      txtValue: null,
      httpUrl: null,
      httpBody: null,
      cname: "_acme-challenge.docs.example.com",
      cnameTarget: "docs.example.com.0123abcd.dcv.cloudflare.com",
    },
  ],
  certificateMethod: "txt",
  dnsRecord: { type: "CNAME", name: "docs.example.com", target: "cname.doxa.page", proxyStatus: "dns_only" },
  verificationError: null,
  routingStatus: "pending",
  routingHttpStatus: null,
  routingError: null,
  routingCheckedAt: null,
  createdAt: "2026-12-24T12:00:00.000Z",
  updatedAt: "2026-12-24T12:00:00.000Z",
  ...overrides,
});

const issued = { providerStatus: "active", providerSslStatus: "active", verificationStatus: "verified" } as const;

describe("a domain for an agent", () => {
  test("lists the records to add before the DNS change", () => {
    const result = agentDomainSchema.parse(toAgentDomain(domain({ providerStatus: "active" })));

    expect(result.setupRecords).toEqual([
      {
        purpose: "certificate",
        type: "CNAME",
        name: "_acme-challenge.docs.example.com",
        value: "docs.example.com.0123abcd.dcv.cloudflare.com",
        isFound: false,
      },
      {
        purpose: "ownership",
        type: "TXT",
        name: "_cf-custom-hostname.docs.example.com",
        value: "ownership-token",
        isFound: true,
      },
    ]);
  });

  test.each([
    ["Add the records in setupRecords", {}],
    ["The certificate is ready. Point the CNAME record of docs.example.com to cname.doxa.page", issued],
    ["The CNAME record is locked", { ...issued, dnsRecord: null, dnsLocked: true }],
    ["Keep the CNAME record _acme-challenge.docs.example.com", { ...issued, routingStatus: "healthy" }],
    ["The domain was live, and the last check failed", { ...issued, routingStatus: "failed" }],
    ["The certificate check failed", { verificationStatus: "failed" }],
    ["Point the CNAME record of docs.example.com to cname.doxa.page", { certificateMethod: null }],
    ["The CNAME record is locked", { certificateMethod: null, dnsRecord: null, dnsLocked: true }],
    ["Add the proxy rule for https://example.com/docs", { kind: "subpath", publicUrl: "https://example.com/docs", certificateMethod: null }],
  ] as Array<[string, Partial<DocsDomainDto>]>)("the next step says %j", (text, state) => {
    expect(toAgentDomain(domain(state)).nextStep).toContain(text);
  });

  test("a Doxa subdomain needs no step, and a default domain no early records", () => {
    expect(toAgentDomain(domain({ kind: "doxa_subdomain", certificateMethod: null }))).not.toHaveProperty("nextStep");
    expect(toAgentDomain(domain({ certificateMethod: null }))).not.toHaveProperty("setupRecords");
  });
});
