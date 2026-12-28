import { and, eq, inArray, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { schema } from "@doxahq/db";
import {
  isCustomerDocsDomainKind,
  type DocsDomainKind,
  type DocsDomainRoutingStatus,
  type DocsDomainStatus,
  type DocsDomainVerificationStatus,
} from "@doxahq/contracts";

/**
 * Which address of a site is its one public address, and which ones only
 * redirect there. A redirecting address serves no pages and needs no
 * pre-render.
 *
 * A customer's address works when it is active, verified, and its last routing
 * check reached Doxa: a redirect to an address that does not reach Doxa would
 * take the site down. Among the working ones:
 *
 * 1. a subpath (`example.com/docs`) wins, because a site moves there to have
 *    its docs on the main domain. The `doxa.page` hostname and every custom
 *    domain redirect to it;
 * 2. else the oldest custom domain wins, and only the `doxa.page` hostname
 *    redirects to it.
 *
 * This module holds the rules once, in SQL and in TypeScript. The SQL helpers
 * read `docs_domains` in a subquery, so `siteId` must be a value or a column
 * of another table.
 */

const CUSTOMER_DOMAIN_KINDS = schema.docsDomains.kind.enumValues.filter(
  isCustomerDocsDomainKind,
);

/** SQL: the domains that a customer connected. Each one counts for the plan limit. */
export function isCustomerDomainRow(): SQL {
  return inArray(schema.docsDomains.kind, CUSTOMER_DOMAIN_KINDS);
}

/** SQL: the resolver answers for this row. */
export function isRoutableDomainRow(): SQL {
  return and(
    eq(schema.docsDomains.status, "active"),
    eq(schema.docsDomains.verificationStatus, "verified"),
  )!;
}

/**
 * SQL: the part of `waitsForDnsChange` (contracts) after verification: the
 * certificate is prepared, and the hostname still opens the customer's old site.
 */
export function waitsForDnsChangeRow(): SQL {
  // `is not distinct from`: the method of most rows is null.
  return and(
    sql`${schema.docsDomains.certificateMethod} is not distinct from 'txt'`,
    eq(schema.docsDomains.routingStatus, "pending"),
  )!;
}

/** SQL: the customer domain rows of `siteId` that work. */
export function canonicalDomainCondition(siteId: AnyColumn | string): SQL {
  return and(
    eq(schema.docsDomains.siteId, siteId),
    isCustomerDomainRow(),
    isRoutableDomainRow(),
    eq(schema.docsDomains.routingStatus, "healthy"),
  )!;
}

/** SQL: sorts the rows of `canonicalDomainCondition`; the first one is canonical. */
export function canonicalDomainOrder(): SQL[] {
  return [
    sql`${schema.docsDomains.kind} = 'subpath' desc`,
    sql`${schema.docsDomains.createdAt} asc`,
    sql`${schema.docsDomains.id} asc`,
  ];
}

/** SQL: whether the site's `doxa.page` hostname redirects to a customer domain. */
export function siteRedirectsToCustomerDomain(siteId: AnyColumn | string): SQL {
  return sql`exists (select 1 from ${schema.docsDomains} where ${canonicalDomainCondition(siteId)})`;
}

/**
 * SQL: the rows of the site that serve pages. A custom domain of a site with
 * a working subpath redirects instead.
 */
export function servingDomainCondition(siteId: AnyColumn | string): SQL {
  const siteHasSubpath = sql`exists (
    select 1 from ${schema.docsDomains} as subpath
    where subpath.site_id = ${siteId}
      and subpath.kind = 'subpath'
      and subpath.status = 'active'
      and subpath.verification_status = 'verified'
      and subpath.routing_status = 'healthy'
  )`;
  return and(
    isRoutableDomainRow(),
    or(
      eq(schema.docsDomains.kind, "subpath"),
      and(
        eq(schema.docsDomains.kind, "custom_domain"),
        sql`not ${siteHasSubpath}`,
      ),
    ),
  )!;
}

/** The rule of `canonicalDomainCondition` for one row, to detect a change of it. */
export function isCanonicalDomain(domain: {
  kind: DocsDomainKind;
  status: DocsDomainStatus;
  verificationStatus: DocsDomainVerificationStatus;
  routingStatus: DocsDomainRoutingStatus;
}): boolean {
  return (
    isCustomerDocsDomainKind(domain.kind) &&
    domain.status === "active" &&
    domain.verificationStatus === "verified" &&
    domain.routingStatus === "healthy"
  );
}
