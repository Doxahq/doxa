import type { ValidationIssue } from "@doxahq/contracts/validation";
import type { ResolvedSiteConfig } from "../schema/site-config";
import {
  REDIRECT_WILDCARD,
  resolveDocsRedirect,
  type DocsRedirect,
} from "../redirects";
import { createValidationIssue } from "@doxahq/contracts/validation-messages";

function inspectLinks(
  links: readonly { href: string }[],
  path: string,
  pages: ReadonlySet<string>,
): ValidationIssue[] {
  const seen = new Set<string>();
  return links.flatMap((link, index) => {
    const issues: ValidationIssue[] = [];
    const pointer = `${path}/${index}/href`;
    if (seen.has(link.href))
      issues.push(
        createValidationIssue("duplicate_link", pointer, undefined, "warning"),
      );
    seen.add(link.href);
    if (link.href.startsWith("/") && !pages.has(link.href)) {
      issues.push(
        createValidationIssue(
          "link_target_not_found",
          pointer,
          undefined,
          "warning",
        ),
      );
    }
    return issues;
  });
}

/** A redirect without effect, and a target that neither a page nor a redirect answers. */
function inspectRedirects(
  redirects: readonly DocsRedirect[],
  pages: ReadonlySet<string>,
): ValidationIssue[] {
  const isPage = (href: string) => pages.has(href);
  return redirects.flatMap(({ from, to }, index) => {
    const issues: ValidationIssue[] = [];
    if (pages.has(from)) {
      issues.push(
        createValidationIssue(
          "redirect_from_page",
          `/redirects/${index}/from`,
          undefined,
          "warning",
        ),
      );
    }
    if (
      to !== "/" &&
      !to.endsWith(REDIRECT_WILDCARD) &&
      !isPage(to) &&
      !isPage(resolveDocsRedirect(redirects, to, isPage) ?? to)
    ) {
      issues.push(
        createValidationIssue(
          "link_target_not_found",
          `/redirects/${index}/to`,
          undefined,
          "warning",
        ),
      );
    }
    return issues;
  });
}

export function validateSiteConfigLinks(
  config: ResolvedSiteConfig,
  pageHrefs: readonly string[],
): ValidationIssue[] {
  const pages = new Set(pageHrefs);
  const issues = inspectLinks(config.navbar.links, "/navbar/links", pages);
  config.footer.groups.forEach((group, index) => {
    issues.push(
      ...inspectLinks(group.links, `/footer/groups/${index}/links`, pages),
    );
  });
  if (
    config.navbar.cta?.href.startsWith("/") &&
    !pages.has(config.navbar.cta.href)
  ) {
    issues.push(
      createValidationIssue(
        "link_target_not_found",
        "/navbar/cta/href",
        undefined,
        "warning",
      ),
    );
  }
  issues.push(...inspectRedirects(config.redirects ?? [], pages));
  return issues;
}
