import {
  docsDomainPreparationStage,
  preparesCertificateFirst,
  type DocsDomainDto,
} from "@doxahq/contracts"

export type DocsDomainStageState = "ready" | "checking" | "failed"
export type DocsDomainStatusTone = "muted" | "success" | "warning" | "danger"

export interface DocsDomainStage {
  label: "Hostname" | "TLS" | "Delivery" | "Proxy rule"
  state: DocsDomainStageState
  detail: string
}

export interface DocsDomainStatusView {
  overall: {
    label:
      | "Ready"
      | "Setting up"
      | "Ready for the DNS change"
      | "Waiting for the URL check"
      | "Needs attention"
      | "Disabled"
    tone: DocsDomainStatusTone
  }
  stages: DocsDomainStage[]
  summary: string
}

const FAILED_PROVIDER_STATUSES = new Set([
  "blocked",
  "deleted",
  "failed",
  "validation_timed_out",
])

export function getDocsDomainStatus(domain: DocsDomainDto): DocsDomainStatusView {
  return domain.kind === "subpath" ? getSubpathStatus(domain) : getHostnameStatus(domain)
}

/**
 * The address that readers open, among the domains that work. A subpath wins,
 * because the other addresses redirect to it.
 */
export function findLiveDomain(domains: readonly DocsDomainDto[]): DocsDomainDto | undefined {
  const ready = domains.filter((domain) => getDocsDomainStatus(domain).overall.label === "Ready")
  return ready.find((domain) => domain.kind === "subpath") ?? ready[0]
}

/** A subpath has no DNS record or certificate at Doxa: only the customer's proxy rule can fail. */
function getSubpathStatus(domain: DocsDomainDto): DocsDomainStatusView {
  const stage = (state: DocsDomainStageState, detail: string): DocsDomainStage[] =>
    [{ label: "Proxy rule", state, detail }]

  if (domain.routingStatus === "healthy") {
    return {
      overall: { label: "Ready", tone: "success" },
      stages: stage("ready", "Reaches your docs"),
      summary: "Your site shows the docs at this address. The other addresses of the docs redirect here.",
    }
  }
  if (domain.verificationStatus === "verified") {
    return {
      overall: { label: "Needs attention", tone: "danger" },
      stages: stage("failed", "No longer reaches your docs"),
      summary: "The proxy rule worked before, and the last check failed. Until a check passes, the other addresses of the docs do not redirect here.",
    }
  }
  return {
    overall: { label: "Setting up", tone: "warning" },
    stages: stage("checking", domain.routingCheckedAt ? "The last check failed" : "Waiting for check"),
    summary: "Add the proxy rule to your own site, then check again.",
  }
}

function getHostnameStatus(domain: DocsDomainDto): DocsDomainStatusView {
  const stages = [
    getHostnameStage(domain),
    getTlsStage(domain),
    getDeliveryStage(domain),
  ]

  if (domain.status === "disabled") {
    return {
      overall: { label: "Disabled", tone: "muted" },
      stages,
      summary: "This domain is disabled and no longer routes to this project.",
    }
  }

  if (stages.some((stage) => stage.state === "failed")) {
    return {
      overall: { label: "Needs attention", tone: "danger" },
      stages,
      summary: getFailureSummary(domain),
    }
  }

  if (stages.every((stage) => stage.state === "ready")) {
    return {
      overall: { label: "Ready", tone: "success" },
      stages,
      summary: "The hostname, certificate, and documentation delivery are working.",
    }
  }

  if (preparesCertificateFirst(domain)) {
    return { ...getPreparationProgress(domain), stages }
  }

  return {
    overall: { label: "Setting up", tone: "warning" },
    stages,
    summary: "Complete the DNS setup, then check again to validate the hostname, certificate, and delivery.",
  }
}

/** The certificate comes before the DNS change, so a waiting domain is not a broken one. */
function getPreparationProgress(domain: DocsDomainDto): Pick<DocsDomainStatusView, "overall" | "summary"> {
  switch (docsDomainPreparationStage(domain)) {
    case "ready_for_dns":
      return {
        overall: { label: "Ready for the DNS change", tone: "success" },
        summary: "The certificate is ready. Change the CNAME record when you want to move your docs to Doxa.",
      }
    case "locked":
      return {
        overall: { label: "Waiting for the URL check", tone: "warning" },
        summary: "The certificate is ready. Resolve the old URLs of your import before you move your docs.",
      }
    default:
      return {
        overall: { label: "Setting up", tone: "warning" },
        summary: "Your live site stays where it is while Doxa prepares the certificate.",
      }
  }
}

function getHostnameStage(domain: DocsDomainDto): DocsDomainStage {
  if (isProviderFailure(domain.providerStatus)) {
    return { label: "Hostname", state: "failed", detail: formatStatus(domain.providerStatus) }
  }

  if (domain.providerStatus === "active" || isManagedDomainReady(domain)) {
    return { label: "Hostname", state: "ready", detail: "Active" }
  }

  return { label: "Hostname", state: "checking", detail: formatStatus(domain.providerStatus) }
}

function getFailureSummary(domain: DocsDomainDto): string {
  if (domain.routingStatus === "failed") {
    return "The hostname and certificate can be active while delivery to the docs renderer still fails."
  }

  return "Cloudflare could not finish the hostname or certificate check. Review the details below, then check again."
}

function getTlsStage(domain: DocsDomainDto): DocsDomainStage {
  if (domain.verificationStatus === "failed" || isProviderFailure(domain.providerSslStatus)) {
    return { label: "TLS", state: "failed", detail: formatStatus(domain.providerSslStatus) }
  }

  if (domain.providerSslStatus === "active" || isManagedDomainReady(domain)) {
    return { label: "TLS", state: "ready", detail: "Certificate active" }
  }

  return { label: "TLS", state: "checking", detail: formatStatus(domain.providerSslStatus) }
}

function getDeliveryStage(domain: DocsDomainDto): DocsDomainStage {
  if (domain.routingStatus === "failed") {
    return {
      label: "Delivery",
      state: "failed",
      detail: domain.routingHttpStatus ? `HTTP ${domain.routingHttpStatus}` : "Check failed",
    }
  }

  if (domain.routingStatus === "healthy") {
    return {
      label: "Delivery",
      state: "ready",
      detail: "Responding",
    }
  }

  if (isManagedDomainReady(domain)) {
    return { label: "Delivery", state: "ready", detail: "Managed by Doxa" }
  }

  return {
    label: "Delivery",
    state: "checking",
    detail: getPendingDeliveryDetail(domain),
  }
}

function getPendingDeliveryDetail(domain: DocsDomainDto): string {
  if (domain.providerSslStatus === "active" && preparesCertificateFirst(domain)) return "Waiting for the DNS change"
  return domain.verificationStatus === "verified" ? "Waiting for check" : "Waiting for TLS"
}

function isManagedDomainReady(domain: DocsDomainDto): boolean {
  return domain.kind === "doxa_subdomain"
    && domain.status === "active"
    && domain.verificationStatus === "verified"
}

function isProviderFailure(status: string | null): boolean {
  return status !== null && FAILED_PROVIDER_STATUSES.has(status)
}

function formatStatus(status: string | null): string {
  return status ? status.replace(/_/g, " ") : "Pending"
}
