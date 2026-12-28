import { createElement, type ComponentProps, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { describe, expect, test, vi } from "vitest"
import type { DocsDomainDto } from "@doxahq/contracts"

// The cards render without a router here.
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, params, children }: { to: string; params: Record<string, string>; children: ReactNode }) =>
    createElement("a", { href: to.replace(/\$(\w+)/g, (_match, key: string) => params[key] ?? "") }, children),
}))

import { DocsDomainCard } from "~/components/dashboard/docs-domain-card"

describe("DocsDomainCard", () => {
  test("shows certificate success and delivery failure as separate stages", () => {
    const markup = renderCard({
      domain: createDomain(),
      isChecking: false,
      isDeleting: false,
      onCheck: vi.fn(),
      onDelete: vi.fn(async () => null),
    })

    expect(markup).toContain("Needs attention")
    expect(markup).toContain("Hostname")
    expect(markup).toContain("TLS")
    expect(markup).toContain("Delivery")
    expect(markup).toContain("HTTP 522")
    expect(markup).toContain("Cloudflare reached the custom hostname")
    expect(markup).toContain("Check again")
    expect(markup).toContain("Delete")
  })

  test("shows a subpath by its public address, with the proxy rule and no DNS setup", () => {
    const markup = renderCard({
      domain: createDomain({
        kind: "subpath",
        hostname: "acme--proxy.doxa.page",
        publicUrl: "https://example.com/docs",
        verificationStatus: "pending",
        routingStatus: "pending",
        routingHttpStatus: null,
        routingError: null,
        routingCheckedAt: null,
        dnsRecord: null,
      }),
      isChecking: false,
      isDeleting: false,
      onCheck: vi.fn(),
      onDelete: vi.fn(async () => null),
    })

    expect(markup).toContain('href="https://example.com/docs"')
    expect(markup).toContain("Proxy setup")
    expect(markup).toContain("https://acme--proxy.doxa.page/docs/:path*")
    expect(markup).not.toContain("DNS setup")
    expect(markup).not.toContain("TLS")
  })

  test("keeps DNS setup visible when the API cannot provide a target", () => {
    const markup = renderCard({
      domain: createDomain({
        verificationStatus: "pending",
        providerStatus: "pending",
        providerSslStatus: "pending_validation",
        dnsRecord: null,
        routingStatus: "pending",
        routingHttpStatus: null,
        routingError: null,
        routingCheckedAt: null,
      }),
      isChecking: false,
      isDeleting: false,
      onCheck: vi.fn(),
      onDelete: vi.fn(async () => null),
    })

    expect(markup).toContain("DNS setup")
    expect(markup).toContain("DNS configuration unavailable")
    expect(markup).toContain("Doxa cannot provide the CNAME target for this environment.")
    expect(markup).not.toContain("Detecting your DNS host")
  })

  test("shows complete DNS instructions with copy actions before verification", () => {
    const markup = renderCard({
      domain: createDomain({
        verificationStatus: "pending",
        providerStatus: "pending",
        providerSslStatus: "pending_validation",
        routingStatus: "pending",
        routingHttpStatus: null,
        routingError: null,
        routingCheckedAt: null,
      }),
      isChecking: false,
      isDeleting: false,
      onCheck: vi.fn(),
      onDelete: vi.fn(async () => null),
    })

    expect(markup).toContain("DNS setup")
    expect(markup).toContain("CNAME")
    expect(markup).toContain("docs.example.com")
    expect(markup).toContain("cname.doxa.page")
    expect(markup).toContain('aria-label="Copy DNS name"')
    expect(markup).toContain('aria-label="Copy DNS target"')
    expect(markup).toContain('aria-label="Detecting your DNS host"')
  })

  test("shows only the CNAME record to add, not ownership or HTTP challenge values", () => {
    const markup = renderCard({
      domain: createDomain({
        verificationStatus: "pending",
        providerStatus: "pending",
        providerSslStatus: "pending_validation",
        ownershipVerification: {
          type: "txt",
          name: "_cf-custom-hostname.docs.example.com",
          value: "verification-token",
        },
        ownershipVerificationHttp: {
          url: "http://docs.example.com/.well-known/cf-custom-hostname-challenge/abc",
          body: "challenge-body",
        },
        routingStatus: "pending",
        routingHttpStatus: null,
        routingError: null,
        routingCheckedAt: null,
      }),
      isChecking: false,
      isDeleting: false,
      onCheck: vi.fn(),
      onDelete: vi.fn(async () => null),
    })

    expect(markup).not.toContain("Ownership")
    expect(markup).not.toContain("verification-token")
    expect(markup).not.toContain("HTTP URL")
    expect(markup).not.toContain("cf-custom-hostname-challenge")
    expect(markup).not.toContain("challenge-body")
    expect(markup.match(/class="min-w-0 rounded-md border border-border bg-muted\/10 px-3 py-2"/g)).toHaveLength(3)
  })

  test("replaces certificate challenge details with automatic issuance guidance", () => {
    const markup = renderCard({
      domain: createDomain({
        verificationStatus: "pending",
        providerStatus: "pending",
        providerSslStatus: "pending_validation",
        routingStatus: "pending",
        routingHttpStatus: null,
        routingError: null,
        routingCheckedAt: null,
        sslValidationRecords: [
          {
            status: "pending",
            txtName: null,
            txtValue: null,
            httpUrl: "http://docs.example.com/.well-known/acme-challenge/acme-token",
            httpBody: "acme-token.acme-response",
          },
        ],
      }),
      isChecking: false,
      isDeleting: false,
      onCheck: vi.fn(),
      onDelete: vi.fn(async () => null),
    })

    expect(markup).toContain('aria-label="Automatic certificate issuance"')
    expect(markup).toContain("Doxa issues the SSL certificate automatically after the record works.")
    expect(markup).not.toContain("SSL HTTP URL")
    expect(markup).not.toContain("acme-token")
    expect(markup).not.toContain("acme-response")
  })

  test("hides DNS instructions after hostname and certificate verification", () => {
    const markup = renderCard({
      domain: createDomain(),
      isChecking: false,
      isDeleting: false,
      onCheck: vi.fn(),
      onDelete: vi.fn(async () => null),
    })

    expect(markup).not.toContain("DNS setup")
    expect(markup).not.toContain("cname.doxa.page")
  })
})

describe("DocsDomainCard for an address with a live site", () => {
  const prepared = (overrides: Partial<DocsDomainDto> = {}) =>
    renderCard({
      domain: createDomain({
        certificateMethod: "txt",
        verificationStatus: "pending",
        providerStatus: "pending",
        providerSslStatus: "pending_validation",
        routingStatus: "pending",
        routingHttpStatus: null,
        routingError: null,
        routingCheckedAt: null,
        ownershipVerification: {
          type: "txt",
          name: "_cf-custom-hostname.docs.example.com",
          value: "ownership-token",
        },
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
        ...overrides,
      }),
      isChecking: false,
      isDeleting: false,
      onCheck: vi.fn(),
      onDelete: vi.fn(async () => null),
    })
  const issued = {
    verificationStatus: "verified",
    providerStatus: "active",
    providerSslStatus: "active",
  } as const

  test("first shows the records that do not move the site, and keeps the CNAME target back", () => {
    const markup = prepared()

    expect(markup).toContain("Setting up")
    expect(markup).toContain("Add these DNS records")
    expect(markup).toContain("_acme-challenge.docs.example.com")
    expect(markup).toContain("docs.example.com.0123abcd.dcv.cloudflare.com")
    expect(markup).toContain("_cf-custom-hostname.docs.example.com")
    expect(markup).toContain("ownership-token")
    expect(markup.match(/not found yet/g)).toHaveLength(2)
    expect(markup).toContain('aria-label="Copy certificate record value"')
    expect(markup).not.toContain("cname.doxa.page")
  })

  test("says that Cloudflare still creates the records", () => {
    expect(prepared({ ownershipVerification: null, sslValidationRecords: [] })).toContain("Doxa is creating the records")
  })

  test("shows the CNAME guide when the certificate is ready, also after verification", () => {
    const markup = prepared(issued)

    expect(markup).toContain("Ready for the DNS change")
    expect(markup).toContain("Certificate ready")
    expect(markup).toContain("cname.doxa.page")
    expect(markup).not.toContain("not found yet")
    expect(markup).not.toContain("Needs attention")
  })

  test("explains an ownership check that can pass only after the change", () => {
    const markup = prepared({ providerSslStatus: "active" })

    expect(markup).toContain("cname.doxa.page")
    expect(markup).toContain("unless your DNS is on Cloudflare")
  })

  test.each([
    ["a prepared domain", { ...issued, dnsLocked: true, dnsRecord: null }],
    ["a domain with the default certificate", { certificateMethod: null, dnsLocked: true, dnsRecord: null }],
  ] as const)("a lock replaces the CNAME step of %s with a link to the import", (_name, state) => {
    const markup = prepared(state)

    expect(markup).toContain("The CNAME record is locked.")
    expect(markup).toContain('href="/dashboard/projects/project-1/import"')
    expect(markup).not.toContain("DNS configuration unavailable")
  })

  test("a live domain shows only the record that must stay", () => {
    const markup = prepared({ ...issued, routingStatus: "healthy" })

    expect(markup).toContain("It renews the certificate.")
    expect(markup).not.toContain("Add these DNS records")
    expect(markup).not.toContain("cname.doxa.page")
  })
})

/** The DNS host lookup stays pending in a static render, so the steps show their skeleton. */
function renderCard(props: ComponentProps<typeof DocsDomainCard>): string {
  const client = new QueryClient()
  return renderToStaticMarkup(createElement(QueryClientProvider, { client }, createElement(DocsDomainCard, props)))
}

function createDomain(overrides: Partial<DocsDomainDto> = {}): DocsDomainDto {
  return {
    id: "domain-1",
    projectId: "project-1",
    siteId: "site-1",
    hostname: "docs.example.com",
    publicUrl: null,
    kind: "custom_domain",
    status: "active",
    verificationStatus: "verified",
    provider: "cloudflare",
    providerHostnameId: "hostname-1",
    providerStatus: "active",
    providerSslStatus: "active",
    ownershipVerification: null,
    ownershipVerificationHttp: null,
    sslValidationRecords: [],
    dnsRecord: {
      type: "CNAME",
      name: "docs.example.com",
      target: "cname.doxa.page",
      proxyStatus: "dns_only",
    },
    verificationError: null,
    routingStatus: "failed",
    routingHttpStatus: 522,
    routingError: "Cloudflare reached the custom hostname, but the documentation origin returned HTTP 522.",
    routingCheckedAt: "2026-08-31T10:00:00.000Z",
    createdAt: "2026-08-30T17:00:00.000Z",
    updatedAt: "2026-08-31T10:00:00.000Z",
    ...overrides,
  }
}
