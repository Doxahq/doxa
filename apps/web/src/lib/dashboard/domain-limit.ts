import { isCustomerDocsDomainKind, type DocsDomainDto } from "@doxahq/contracts"

/** The domains that use the plan's custom domain limit. A subpath uses one too. */
export function countCustomDomains(domains: readonly DocsDomainDto[]): number {
  return domains.filter((domain) => isCustomerDocsDomainKind(domain.kind)).length
}

export function hasReachedCustomDomainLimit(
  domains: DocsDomainDto[],
  customDomainLimit: number,
): boolean {
  return countCustomDomains(domains) >= customDomainLimit
}
