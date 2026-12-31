import { DOCS_PAGE_SLUG_PATTERN } from "@doxahq/contracts";
import { DOCS_IMPORT_LIMITS, type DocsImportReport, type DocsImportReportItem, type DocsImportReportList } from "@doxahq/contracts/docs-import";
import { normalizeHref } from "@doxahq/docs-engine";
import type { ConvertedPage, ConvertedSite } from "@doxahq/docs-import/types";
import { parseSiteConfigLenient, SITE_REDIRECT_LIMITS, type SiteConfigInput } from "@doxahq/site-config";
import type { Env } from "../../env";
import type { DocsImportTarget } from "../../repositories/docs-imports";
import { SiteAssetsService } from "../site-assets/service";
import { DocsImportError } from "./errors";
import { importImages } from "./imported-images";
import type { SiteContent } from "./version-files";

/** Leaves room for the other settings in the 256 KB of a site config. */
const MAX_REDIRECT_BYTES = 200 * 1024;

export interface ImportedSite {
  content: SiteContent;
  report: DocsImportReport;
  oldUrls: string[];
}

/** Turns the converter's answer into the content of a Doxa version. */
export async function toImportedSite(
  env: Env,
  target: Pick<DocsImportTarget, "projectId" | "siteId">,
  site: ConvertedSite,
  images: Map<string, Uint8Array>,
): Promise<ImportedSite> {
  const skipped: DocsImportReportItem[] = [];
  const pages = usablePages(site.pages, skipped);
  if (pages.length === 0) throw new DocsImportError("docs_not_found");

  // Before the page images: those leave `images` when they are ready.
  const branding = await uploadBranding(env, target, site, images, skipped);
  const imported = await importImages(env, { pages, images: site.images }, images);
  const hrefs = new Set(pages.map(({ href }) => href));
  const siteConfig = buildSiteConfig(site, branding, hrefs, skipped);

  return {
    content: {
      pages: imported.pages.map(({ title, href, content }) => ({ title, href, content })),
      navigation: {
        sections: site.sections.map(({ slug, label }) => ({
          slug,
          label,
          ...(slug === "default" ? { default: true } : {}),
        })),
        nodesBySection: new Map(
          site.sections.map(({ slug, nodes }) => [slug, nodes.filter((node) => !("href" in node) || hrefs.has(normalizeHref(node.href)))]),
        ),
      },
      siteConfig,
      assets: imported.files,
    },
    report: {
      ...site.report,
      pageCount: pages.length,
      imageCount: imported.files.length,
      redirectCount: siteConfig.redirects?.length ?? 0,
      missingImages: withItems(site.report.missingImages, imported.missing),
      skipped: withItems(site.report.skipped, skipped),
    },
    oldUrls: [...new Set(site.oldUrls)],
  };
}

/** The converter read untrusted files, so each address is checked again before it becomes a storage path. */
function usablePages(pages: readonly ConvertedPage[], skipped: DocsImportReportItem[]): ConvertedPage[] {
  const usable = new Map<string, ConvertedPage>();
  for (const page of pages) {
    const href = normalizeHref(page.href);
    const isValid = href === "/" || DOCS_PAGE_SLUG_PATTERN.test(href.slice(1));
    if (isValid && !usable.has(href)) {
      usable.set(href, { ...page, href });
      continue;
    }
    skipped.push({
      sourcePath: page.sourcePath,
      href: null,
      detail: page.href.slice(0, 500),
      message: isValid ? "Another page already has this address." : "Doxa cannot serve a page at this address.",
    });
  }
  return [...usable.values()];
}

type BrandingInput = NonNullable<SiteConfigInput["branding"]>;

async function uploadBranding(
  env: Env,
  target: Pick<DocsImportTarget, "projectId" | "siteId">,
  { branding }: ConvertedSite,
  images: ReadonlyMap<string, Uint8Array>,
  skipped: DocsImportReportItem[],
): Promise<BrandingInput> {
  const assets = SiteAssetsService.fromEnv(env);
  const upload = async (path: string | undefined, kind: "logo" | "favicon") => {
    if (!path) return null;
    try {
      const bytes = images.get(path);
      if (!bytes) throw new Error("The file is not in the repository.");
      return (await assets.uploadForGeneration(target.projectId, target.siteId, kind, bytes)).ref;
    } catch {
      // A site without its logo is better than no site.
      skipped.push({
        sourcePath: path,
        href: null,
        detail: path,
        message: `Doxa could not use this ${kind}. Add it in the site settings.`,
      });
      return null;
    }
  };
  // One after the other: uploads of one site take the same lock.
  const light = await upload(branding.logoLight ?? branding.logoDark, "logo");
  const dark = branding.logoDark && branding.logoDark !== branding.logoLight ? await upload(branding.logoDark, "logo") : light;
  // Mintlify and GitBook show an uploaded logo alone, without the site name.
  const showName = light === null && dark === null ? {} : { showName: false };
  return { logo: { light, dark, ...showName }, favicon: await upload(branding.favicon, "favicon") };
}

function buildSiteConfig(
  site: ConvertedSite,
  branding: BrandingInput,
  hrefs: ReadonlySet<string>,
  skipped: DocsImportReportItem[],
) {
  const { name, description, primaryColor, primaryColorDark } = site.branding;
  const redirects = redirectsWithinLimits(site.redirects);
  const homePage = site.homePage === undefined ? undefined : normalizeHref(site.homePage);
  const { config, droppedPaths } = parseSiteConfigLenient({
    name: name.slice(0, 80),
    ...(description ? { description: description.slice(0, 300) } : {}),
    branding,
    ...(primaryColor
      ? {
          theme: {
            primary: primaryColor,
            ...(primaryColorDark ? { tokens: { dark: { primary: primaryColorDark } } } : {}),
          },
        }
      : {}),
    ...(site.links ?? {}),
    ...(homePage && hrefs.has(homePage) ? { homePage } : {}),
    ...(redirects.length > 0 ? { redirects } : {}),
  });
  if (droppedPaths.some((path) => /^\/?(?:navbar|footer)\b/.test(path))) {
    skipped.push({
      sourcePath: "",
      href: null,
      detail: "navbar and footer",
      message: "Doxa could not use a link of the navbar or the footer. Compare them with the old site.",
    });
  }
  const kept = config.redirects?.length ?? 0;
  if (kept < site.redirects.length) {
    skipped.push({
      sourcePath: "",
      href: null,
      detail: "redirects",
      message: `Doxa left out ${site.redirects.length - kept} of ${site.redirects.length} redirects: they are not valid, or the site has more than ${SITE_REDIRECT_LIMITS.entries}.`,
    });
  }
  return config;
}

function redirectsWithinLimits(redirects: ConvertedSite["redirects"]): ConvertedSite["redirects"] {
  let bytes = 0;
  return redirects.slice(0, SITE_REDIRECT_LIMITS.entries).filter((redirect) => {
    bytes += new TextEncoder().encode(JSON.stringify(redirect)).byteLength + 1;
    return bytes <= MAX_REDIRECT_BYTES;
  });
}

/** Adds entries to a report list. The count stays exact when the list is full. */
export function withItems(list: DocsImportReportList, items: readonly DocsImportReportItem[]): DocsImportReportList {
  return {
    count: list.count + items.length,
    items: [...list.items, ...items].slice(0, DOCS_IMPORT_LIMITS.maxReportItems),
  };
}
