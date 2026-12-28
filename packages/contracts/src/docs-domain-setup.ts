import type { DocsDomainDto } from "./index";

/**
 * The setup of a custom domain whose address has a live site now (certificate
 * method `txt`): the certificate comes first, then the CNAME record changes.
 * See `docs/current/custom-domain-certificates.md`.
 */

type DomainState = Pick<
  DocsDomainDto,
  "kind" | "certificateMethod" | "verificationStatus" | "routingStatus"
>;

export type DocsDomainPreparationStage =
  /** Cloudflare waits for the records, or issues the certificate. */
  | "preparing"
  /** The certificate is ready, and old URLs of an import do not resolve yet. */
  | "locked"
  /** The certificate is ready, so the CNAME record can change. */
  | "ready_for_dns"
  /** The CNAME record changed. The address reached Doxa at least once. */
  | "switched"
  | "failed";

/** A record to add before the CNAME record changes. It does not move the site. */
export interface DocsDomainPreparationRecord {
  purpose: "ownership" | "certificate";
  type: "TXT" | "CNAME";
  name: string;
  value: string;
  /** Cloudflare found the record. */
  isFound: boolean;
}

export function preparesCertificateFirst(
  domain: Pick<DomainState, "kind" | "certificateMethod">,
): boolean {
  return domain.kind === "custom_domain" && domain.certificateMethod === "txt";
}

/**
 * The domain is verified, but its CNAME record still points to the old site.
 * The routing check stays `pending` until it passes once, so a later failure
 * is a real one.
 */
export function waitsForDnsChange(domain: DomainState): boolean {
  return (
    preparesCertificateFirst(domain) &&
    domain.verificationStatus === "verified" &&
    domain.routingStatus === "pending"
  );
}

export function docsDomainPreparationStage(domain: DocsDomainDto): DocsDomainPreparationStage {
  if (domain.verificationStatus === "failed") return "failed";
  if (domain.verificationStatus === "verified" && domain.routingStatus !== "pending") return "switched";
  // The certificate alone decides: when the DNS zone of the customer is on
  // Cloudflare, the ownership check can pass only after the CNAME change.
  if (domain.providerSslStatus !== "active") return "preparing";
  return domain.dnsLocked ? "locked" : "ready_for_dns";
}

/** Certificate states in which Cloudflare still looks for the DNS record. */
const WAITS_FOR_CERTIFICATE_RECORD = new Set<string | null>([
  null,
  "initializing",
  "initializing_timed_out",
  "pending_validation",
  "validation_timed_out",
]);

export function docsDomainPreparationRecords(
  domain: Pick<
    DocsDomainDto,
    "providerStatus" | "providerSslStatus" | "ownershipVerification" | "sslValidationRecords"
  >,
): DocsDomainPreparationRecord[] {
  const certificateFound = !WAITS_FOR_CERTIFICATE_RECORD.has(domain.providerSslStatus);
  const certificate = domain.sslValidationRecords.flatMap(
    (record): DocsDomainPreparationRecord[] => {
      const purpose = "certificate";
      if (record.cname && record.cnameTarget) {
        return [{ purpose, type: "CNAME", name: record.cname, value: record.cnameTarget, isFound: certificateFound }];
      }
      if (record.txtName && record.txtValue) {
        return [{ purpose, type: "TXT", name: record.txtName, value: record.txtValue, isFound: certificateFound }];
      }
      return [];
    },
  );
  const ownership = domain.ownershipVerification;
  if (!ownership?.name || !ownership.value) return certificate;
  return [
    ...certificate,
    {
      purpose: "ownership",
      type: "TXT",
      name: ownership.name,
      value: ownership.value,
      isFound: domain.providerStatus === "active",
    },
  ];
}

/** What the customer does next, in words, for an agent. Null for a Doxa subdomain. */
export function describeDocsDomainNextStep(domain: DocsDomainDto): string | null {
  if (domain.kind === "doxa_subdomain") return null;
  if (domain.kind === "subpath") {
    return domain.routingStatus === "healthy"
      ? "The address is live. There is nothing to do."
      : `Add the proxy rule for ${domain.publicUrl} on the user's own site, then check the domain again.`;
  }
  if (!preparesCertificateFirst(domain)) return describeDefaultNextStep(domain);

  switch (docsDomainPreparationStage(domain)) {
    case "preparing":
      return docsDomainPreparationRecords(domain).some((record) => !record.isFound)
        ? "Add the records in setupRecords at the DNS host, then check the domain again. Do not change the record of the live site yet."
        : "Doxa prepares the certificate. Check the domain again in a few minutes. Do not change the record of the live site yet.";
    case "locked":
      return LOCKED_NEXT_STEP;
    case "ready_for_dns":
      return `The certificate is ready. ${describeCnameChange(domain)}`;
    case "switched":
      return domain.routingStatus === "healthy"
        ? `The domain is live.${describeRenewalRecord(domain)}`
        : `The domain was live, and the last check failed. ${describeCnameChange(domain)}`;
    case "failed":
      return "The certificate check failed. Read verificationError, correct the DNS records, then check the domain again.";
  }
}

/** The record that must stay after the move, because it renews the certificate. */
export function certificateRenewalRecordName(
  domain: Pick<DocsDomainDto, "sslValidationRecords">,
): string | null {
  return domain.sslValidationRecords.find((record) => record.cname)?.cname ?? null;
}

function describeRenewalRecord(domain: DocsDomainDto): string {
  const name = certificateRenewalRecordName(domain);
  return name ? ` Keep the CNAME record ${name}, because it renews the certificate.` : "";
}

const LOCKED_NEXT_STEP =
  "The CNAME record is locked, because some old URLs of the imported site do not resolve or were not checked. The user must open the import page of the project in the Doxa dashboard and resolve them.";

function describeDefaultNextStep(domain: DocsDomainDto): string {
  if (domain.verificationStatus === "failed") {
    return "The domain check failed. Read verificationError, correct the DNS record, then check the domain again.";
  }
  if (domain.verificationStatus === "verified") {
    return domain.routingStatus === "healthy"
      ? "The domain is live. There is nothing to do."
      : "The hostname and certificate are active. Check the domain again. If the check fails, read routingError.";
  }
  return domain.dnsLocked ? LOCKED_NEXT_STEP : describeCnameChange(domain);
}

function describeCnameChange({ hostname, dnsRecord }: DocsDomainDto): string {
  return dnsRecord
    ? `Point the CNAME record of ${dnsRecord.name} to ${dnsRecord.target} (DNS only, no proxy), then check the domain again.`
    : `Doxa has no CNAME target for ${hostname} in this environment.`;
}
