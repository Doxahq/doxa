import { describe, expect, test } from "vitest"
import type { DocsDomainDto } from "@doxahq/contracts"

import { findLiveDomain, getDocsDomainStatus } from "~/lib/dashboard/domain-status"

describe("getDocsDomainStatus", () => {
  test("does not call a domain ready until delivery works", () => {
    const status = getDocsDomainStatus(createDomain({
      verificationStatus: "verified",
      providerStatus: "active",
      providerSslStatus: "active",
      routingStatus: "failed",
      routingHttpStatus: 522,
    }))

    expect(status.overall).toEqual({ label: "Needs attention", tone: "danger" })
    expect(status.stages).toEqual([
      expect.objectContaining({ label: "Hostname", state: "ready" }),
      expect.objectContaining({ label: "TLS", state: "ready" }),
      expect.objectContaining({ label: "Delivery", state: "failed", detail: "HTTP 522" }),
    ])
  })

  test("calls a domain ready only when all three stages pass", () => {
    const status = getDocsDomainStatus(createDomain({
      status: "active",
      verificationStatus: "verified",
      providerStatus: "active",
      providerSslStatus: "active",
      routingStatus: "healthy",
      routingHttpStatus: 307,
    }))

    expect(status.overall).toEqual({ label: "Ready", tone: "success" })
    expect(status.stages.map((stage) => stage.state)).toEqual(["ready", "ready", "ready"])
    expect(status.stages.find((stage) => stage.label === "Delivery")?.detail).toBe("Responding")
  })

  test("keeps an active hostname separate from a failed certificate", () => {
    const status = getDocsDomainStatus(createDomain({
      verificationStatus: "failed",
      providerStatus: "active",
      providerSslStatus: "validation_timed_out",
      verificationError: "Certificate validation timed out.",
    }))

    expect(status.stages).toEqual([
      expect.objectContaining({ label: "Hostname", state: "ready" }),
      expect.objectContaining({ label: "TLS", state: "failed" }),
      expect.objectContaining({ label: "Delivery", state: "checking" }),
    ])
    expect(status.summary).toContain("certificate check")
  })
})

describe("the status of a domain that moves a live site", () => {
  const issued = {
    certificateMethod: "txt",
    providerStatus: "active",
    providerSslStatus: "active",
    verificationStatus: "verified",
  } as const

  test.each([
    ["Setting up", { certificateMethod: "txt" }],
    ["Ready for the DNS change", issued],
    // The customer's own zone on Cloudflare: the hostname waits for the change.
    ["Ready for the DNS change", { ...issued, providerStatus: "pending", verificationStatus: "pending" }],
    ["Waiting for the URL check", { ...issued, dnsLocked: true }],
    ["Ready", { ...issued, routingStatus: "healthy" }],
    ["Needs attention", { ...issued, routingStatus: "failed" }],
    ["Needs attention", { ...issued, providerSslStatus: "validation_timed_out", verificationStatus: "failed" }],
  ] as const)("is %s for %j", (label, state) => {
    expect(getDocsDomainStatus(createDomain(state)).overall.label).toBe(label)
  })

  test("is not the live address before the DNS change", () => {
    expect(findLiveDomain([createDomain(issued)])).toBeUndefined()
  })
})

describe("the status of a subpath", () => {
  const subpath = (overrides: Partial<DocsDomainDto>) =>
    createDomain({ kind: "subpath", publicUrl: "https://example.com/docs", ...overrides })

  test.each([
    ["Setting up", { verificationStatus: "pending", routingStatus: "pending" }],
    // The customer did not add the rule yet: that is not a failure.
    ["Setting up", { verificationStatus: "pending", routingStatus: "failed" }],
    ["Ready", { verificationStatus: "verified", routingStatus: "healthy" }],
    ["Needs attention", { verificationStatus: "verified", routingStatus: "failed" }],
  ] as const)("is %s for %j, from the proxy rule alone", (label, state) => {
    const status = getDocsDomainStatus(subpath(state))
    expect(status.overall.label).toBe(label)
    expect(status.stages.map((stage) => stage.label)).toEqual(["Proxy rule"])
  })

  test("a working subpath is the live address, because the others redirect to it", () => {
    const ready = { verificationStatus: "verified", routingStatus: "healthy" } as const
    const custom = createDomain({ ...ready, status: "active", providerStatus: "active", providerSslStatus: "active" })

    expect(findLiveDomain([custom, subpath(ready)])?.kind).toBe("subpath")
    expect(findLiveDomain([custom, subpath({ ...ready, routingStatus: "failed" })])?.kind).toBe("custom_domain")
  })
})

function createDomain(overrides: Partial<DocsDomainDto> = {}): DocsDomainDto {
  return {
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
    ownershipVerification: null,
    ownershipVerificationHttp: null,
    sslValidationRecords: [],
    dnsRecord: null,
    verificationError: null,
    routingStatus: "pending",
    routingHttpStatus: null,
    routingError: null,
    routingCheckedAt: null,
    createdAt: "2026-08-30T17:00:00.000Z",
    updatedAt: "2026-08-30T17:00:00.000Z",
    ...overrides,
  }
}
