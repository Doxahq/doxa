import { z } from "zod";

/**
 * Docs import: turns GitBook or Mintlify docs into a Doxa site, from their
 * repository or from the live site. It uses no AI. See
 * `docs/current/docs-import.md`.
 */
export const DOCS_IMPORT_LIMITS = {
  /** Files that the converter reads from one repository. */
  maxFiles: 5_000,
  /** Unpacked bytes of one repository archive. */
  maxRepositoryBytes: 200 * 1024 * 1024,
  /** Public previews that one visitor can start in an hour. */
  previewsPerHour: 5,
  /** Public previews that all visitors together can start in an hour. */
  previewsPerHourTotal: 100,
  /** How long an unclaimed preview stays online. */
  previewLifetimeHours: 24,
  /** Extra old URLs that a person can add to a URL check. */
  maxExtraUrls: 2_000,
  /** Entries kept in each report list. The counts stay exact. */
  maxReportItems: 500,
  /** Pages with their differences that a comparison keeps. The counts stay exact. */
  maxComparedPageItems: 200,
  /** Differences kept for one page. */
  maxPageDifferences: 20,
  /** Pages that the comparison of a preview reads. A project has no such limit. */
  previewComparedPages: 200,
  /** Pages that an import reads from a live site. A preview reads fewer, so a visitor cannot crawl a large site. */
  maxSitePages: 5_000,
  previewSitePages: 1_000,
} as const;

/** The user row that owns every unclaimed preview. No account can sign in to it. */
export const DOCS_IMPORT_PREVIEW_OWNER_ID = "doxa-import-previews";

/** The docs tools that Doxa imports today. */
export const docsImportToolSchema = z.enum(["gitbook", "mintlify"]);
export type DocsImportTool = z.infer<typeof docsImportToolSchema>;

/** The docs tools that the import dialog names but Doxa does not import yet. */
export const docsImportSoonToolSchema = z.enum(["fern", "readme", "docusaurus", "mkdocs"]);
export type DocsImportSoonTool = z.infer<typeof docsImportSoonToolSchema>;

export type DocsImportToolInfo =
  | { tool: DocsImportTool; state: "ready"; name: string; exampleAddress: string }
  | { tool: DocsImportSoonTool; state: "soon"; name: string; exampleAddress: string };

/**
 * Every tool that the import dialog, `/import`, the MCP tool and the error
 * messages name, ready tools first. A tool moves to `ready` here, and every
 * place shows it at once.
 */
export const DOCS_IMPORT_TOOLS = [
  { tool: "gitbook", state: "ready", name: "GitBook", exampleAddress: "acme.gitbook.io" },
  { tool: "mintlify", state: "ready", name: "Mintlify", exampleAddress: "acme.mintlify.app" },
  { tool: "fern", state: "soon", name: "Fern", exampleAddress: "acme.docs.buildwithfern.com" },
  { tool: "readme", state: "soon", name: "ReadMe", exampleAddress: "acme.readme.io" },
  { tool: "docusaurus", state: "soon", name: "Docusaurus", exampleAddress: "docs.acme.com" },
  { tool: "mkdocs", state: "soon", name: "MkDocs", exampleAddress: "docs.acme.com" },
] as const satisfies readonly DocsImportToolInfo[];

/** "GitBook and Mintlify", for a sentence. */
export function readyDocsImportToolNames(): string {
  const names = DOCS_IMPORT_TOOLS.flatMap((info) => (info.state === "ready" ? [info.name] : []));
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? "");
}

/**
 * `repository`: the files come from a GitHub repository.
 * `site`: Doxa reads the published docs site, with no GitHub step.
 */
export const docsImportSourceKindSchema = z.enum(["repository", "site"]);
export type DocsImportSourceKind = z.infer<typeof docsImportSourceKindSchema>;

export const docsImportStatusSchema = z.enum(["queued", "running", "ready", "failed"]);
export type DocsImportStatus = z.infer<typeof docsImportStatusSchema>;

/**
 * `preview`: a public repository, shown on a private link for 24 hours.
 * `project`: the first version of a new project.
 * `sync`: "Sync again" on a project that an import made.
 */
export const docsImportKindSchema = z.enum(["preview", "project", "sync"]);
export type DocsImportKind = z.infer<typeof docsImportKindSchema>;

export const docsImportErrorCodeSchema = z.enum([
  "repository_not_found",
  "repository_app_required",
  "repository_too_large",
  "too_many_files",
  "docs_not_found",
  "docs_tool_unsupported",
  "docs_site_unreadable",
  /** The site answered with a bot challenge, a captcha or a refusal, or its robots.txt forbids the reader. */
  "docs_site_blocked",
  /** A site import publishes only after the person confirms that they own the docs or may copy them. */
  "ownership_not_confirmed",
  /** The site has more pages than an import, or a preview, reads. */
  "site_too_large",
  "repository_unknown",
  "github_rate_limited",
  "project_limit_reached",
  "preview_limit_reached",
  "import_expired",
  "import_not_ready",
  "import_already_claimed",
  "import_in_progress",
  "import_failed",
  /** Doxa is the source of an adopted site, so "Sync again" and a second adoption are closed. */
  "import_adopted",
  /** Doxabot reads code: an adoption needs a linked GitHub repository. */
  "repository_required",
  /** A change of the adoption on a site that nobody adopted. */
  "import_not_adopted",
]);
export type DocsImportErrorCode = z.infer<typeof docsImportErrorCodeSchema>;

/**
 * How much Doxabot may change on an adopted site. `fix`: only what the code
 * proves wrong, no new pages. `fill`: also missing details and new pages.
 * `refresh`: whole sections, to match the code.
 */
export const docsImportChangeScopeSchema = z.enum(["fix", "fill", "refresh"]);
export type DocsImportChangeScope = z.infer<typeof docsImportChangeScopeSchema>;
export const DEFAULT_DOCS_IMPORT_CHANGE_SCOPE: DocsImportChangeScope = "fill";

/**
 * The part of a page's blocks that a Doxabot edit may change before the
 * review holds the page back. Null: no page is held back.
 */
export const ADOPT_REWRITE_LIMITS: Readonly<Record<DocsImportChangeScope, number | null>> = {
  fix: 0.2,
  fill: 0.4,
  refresh: null,
};

const OWNER_REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;

export interface DocsImportSource {
  /** `owner/name`. */
  repository: string;
  /** Branch, tag or commit. Null means the default branch. */
  ref: string | null;
  /** Folder of the docs. Null means that Doxa finds it. */
  path: string | null;
}

/**
 * Reads a pasted link: `owner/name`, a GitHub repository URL, or a
 * `/tree/<ref>/<folder>` URL. Null for anything else, also for other hosts, so
 * the import job can only reach GitHub. A ref with a slash cannot be told from
 * a folder, so the first part is the ref.
 */
export function parseDocsImportLink(input: string): DocsImportSource | null {
  const text = input.trim().replace(/^git@github\.com:/i, "https://github.com/");
  let path = text;
  if (/^(https?:\/\/|(www\.)?github\.com\/)/i.test(text)) {
    let url: URL;
    try {
      url = new URL(/^https?:/i.test(text) ? text : `https://${text}`);
    } catch {
      return null;
    }
    if (!/^(www\.)?github\.com$/i.test(url.hostname)) return null;
    try {
      path = decodeURIComponent(url.pathname);
    } catch {
      return null;
    }
  }
  const [owner, rawName, marker, ref, ...folder] = path.split("/").filter(Boolean);
  if (!owner || !rawName) return null;
  const repository = `${owner}/${rawName.replace(/\.git$/i, "")}`;
  if (!OWNER_REPO.test(repository) || /\/\.{1,2}$/.test(repository)) return null;
  if (marker !== undefined && marker !== "tree" && marker !== "blob") return null;
  if (folder.includes("..")) return null;
  const docsFolder = marker === "blob" ? folder.slice(0, -1) : folder;
  return { repository, ref: ref ?? null, path: docsFolder.join("/") || null };
}

/**
 * Reads the address of a live docs site: `docs.acme.com`, or the URL of any
 * page of it. The result is an `https` URL without query and hash. Null for a
 * link to a code host and for an address that is not on the public internet.
 */
export function parseDocsSiteLink(input: string): string | null {
  const text = input.trim();
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const { protocol, hostname, port, username, password } = url;
  if (!/^https?:$/.test(protocol) || port || username || password) return null;
  // The last part has letters only, so an IP address does not pass.
  if (!/^(?:[a-z0-9_-]+\.)+(?:[a-z]{2,}|xn--[a-z0-9-]+)$/.test(hostname) || hostname.length > 253) return null;
  if (/^(?:www\.)?(?:github\.com|gitlab\.com|bitbucket\.org)$|\.(?:localhost|local|internal|invalid|test|example|onion)$/.test(hostname)) return null;
  return `https://${hostname}${url.pathname}`;
}

/** What a person must know about one page or one block. No code paths to secrets, no page text. */
export const docsImportReportItemSchema = z.object({
  /** File in the source repository. */
  sourcePath: z.string(),
  /** Page on the new site. Null when no page exists for it. */
  href: z.string().nullable(),
  /** The block, link or image: `<Frame>`, `./old.md`, `images/a.png`. */
  detail: z.string(),
  /** One sentence for a person. */
  message: z.string(),
});
export type DocsImportReportItem = z.infer<typeof docsImportReportItemSchema>;

const reportListSchema = z.object({
  count: z.number().int().nonnegative(),
  /** At most `maxReportItems` entries. */
  items: z.array(docsImportReportItemSchema),
});
export type DocsImportReportList = z.infer<typeof reportListSchema>;

export const docsImportReportSchema = z.object({
  tool: docsImportToolSchema,
  /** The docs folder in the repository. Empty for the root. */
  docsPath: z.string(),
  pageCount: z.number().int().nonnegative(),
  imageCount: z.number().int().nonnegative(),
  redirectCount: z.number().int().nonnegative(),
  /** Pages that converted, but hold a block that Doxa replaced by its text. */
  pagesToCheck: reportListSchema,
  /** Links to a page or file that does not exist in the source. */
  brokenLinks: reportListSchema,
  /** Images that are missing, too large or not a supported type. */
  missingImages: reportListSchema,
  /** Other parts that the import left out: languages, versions, external redirects, themes. */
  skipped: reportListSchema,
  /** Only for `sync`. Pages that the team edited in Doxa, so the sync kept them. */
  keptPages: reportListSchema.optional(),
  /** Only for `sync`. */
  changes: z
    .object({ added: z.number().int(), updated: z.number().int(), removed: z.number().int() })
    .optional(),
});
export type DocsImportReport = z.infer<typeof docsImportReportSchema>;

export const docsImportUrlResultSchema = z.object({
  /** The old URL path. */
  from: z.string(),
  result: z.enum(["page", "redirect", "missing"]),
  /** The page that opens. Null when missing. */
  to: z.string().nullable(),
});
export type DocsImportUrlResult = z.infer<typeof docsImportUrlResultSchema>;

export const docsImportUrlCheckSchema = z.object({
  checkedAt: z.string(),
  total: z.number().int().nonnegative(),
  missingCount: z.number().int().nonnegative(),
  /** The missing URLs first, at most `maxReportItems`. */
  results: z.array(docsImportUrlResultSchema),
  /**
   * When a person chose to go on with these missing URLs. A later check keeps
   * it, unless more URLs are missing than the person accepted.
   */
  acceptedAt: z.string().optional(),
});
export type DocsImportUrlCheck = z.infer<typeof docsImportUrlCheckSchema>;

/** Something that a reader finds on only one of the two pages. */
export const docsImportDifferenceSchema = z.object({
  kind: z.enum(["heading", "text", "code", "link", "image", "media", "order"]),
  /** Where it is. `both`: the headings come in another order. */
  side: z.enum(["live", "doxa", "both"]),
  /** The text, the link or the file name, shortened. */
  detail: z.string(),
});
export type DocsImportDifference = z.infer<typeof docsImportDifferenceSchema>;

export const docsImportPageComparisonSchema = z.object({
  /** Page on the new site. */
  href: z.string(),
  liveUrl: z.string(),
  differenceCount: z.number().int().positive(),
  /** At most `maxPageDifferences`. */
  differences: z.array(docsImportDifferenceSchema),
});
export type DocsImportPageComparison = z.infer<typeof docsImportPageComparisonSchema>;

/** The comparison of each Doxa page with the same page of the live docs site. */
export const docsImportComparisonSchema = z.object({
  status: z.enum(["running", "ready", "failed"]),
  /** Address of the live docs. */
  siteUrl: z.string(),
  startedAt: z.string(),
  /** The last time that the counts changed. */
  updatedAt: z.string(),
  finishedAt: z.string().nullable(),
  /** Pages of the new site. */
  pageCount: z.number().int().nonnegative(),
  matched: z.number().int().nonnegative(),
  different: z.number().int().nonnegative(),
  /** Pages that the live site did not show. */
  unreadable: z.number().int().nonnegative(),
  /** Pages with a difference, at most `maxComparedPageItems`. */
  pages: z.array(docsImportPageComparisonSchema),
  /** At most `maxComparedPageItems`. */
  unreadablePages: z.array(
    z.object({ href: z.string(), liveUrl: z.string(), reason: z.enum(["not_found", "no_answer", "unknown_design"]) }),
  ),
  /** Pages in the sitemap of the live site that the new site does not have. Null without a sitemap. */
  onlyLive: z.object({ count: z.number().int().nonnegative(), urls: z.array(z.string()) }).nullable(),
  /** Why it failed or stopped early. One sentence for a person. */
  message: z.string().nullable(),
});
export type DocsImportComparison = z.infer<typeof docsImportComparisonSchema>;

export const docsImportSchema = z.object({
  id: z.string(),
  kind: docsImportKindSchema,
  status: docsImportStatusSchema,
  sourceKind: docsImportSourceKindSchema,
  /** `owner/name` of the repository, or the address of the docs site (`docs.acme.com/docs`) for a site import. */
  repository: z.string(),
  ref: z.string().nullable(),
  path: z.string().nullable(),
  /** The commit, or for a site import the SHA-256 of the pages that Doxa read. */
  commit: z.string().nullable(),
  projectId: z.string().nullable(),
  /** Where the site opens. Null until `ready`. */
  siteUrl: z.string().nullable(),
  /** Address of the live docs site that the import comes from. Null for an import from a GitHub link. */
  sourceSiteUrl: z.string().nullable(),
  report: docsImportReportSchema.nullable(),
  urlCheck: docsImportUrlCheckSchema.nullable(),
  /** Null without a `sourceSiteUrl`, and until the comparison starts. */
  comparison: docsImportComparisonSchema.nullable(),
  error: z.object({ code: docsImportErrorCodeSchema, message: z.string() }).nullable(),
  createdAt: z.string(),
  finishedAt: z.string().nullable(),
  /** Only for a preview. */
  expiresAt: z.string().nullable(),
});
export type DocsImportDto = z.infer<typeof docsImportSchema>;

const importLinkSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine((value) => parseDocsImportLink(value) !== null || parseDocsSiteLink(value) !== null, "invalid_repository_link");

/**
 * The person confirms that they own the docs, or have the right to copy them.
 * A site import needs it, because no GitHub App shows that the person may use the content.
 */
const confirmOwnershipSchema = z.literal(true).optional();

/** `POST /projects/import`. Needs a session. */
export const createDocsImportInputSchema = z
  .object({
    /** `owner/name`, a GitHub link, or the address of a live docs site. */
    repository: importLinkSchema,
    name: z.string().trim().min(1).max(120).optional(),
    teamId: z.uuid().optional(),
    /** Required for the address of a docs site. */
    confirmOwnership: confirmOwnershipSchema,
  })
  .strict();
export type CreateDocsImportInput = z.infer<typeof createDocsImportInputSchema>;

export const createDocsImportResponseSchema = z.object({ import: docsImportSchema });

/** `POST /imports`. Needs no session. */
export const createDocsImportPreviewInputSchema = z
  .object({
    repository: importLinkSchema,
    /** Where the visitor came from: `import_page`, `migrate_gitbook`, `migrate_mintlify`, `lead_link`, `mcp`. */
    entryPoint: z.enum(["import_page", "migrate_gitbook", "migrate_mintlify", "lead_link", "mcp"]).optional(),
  })
  .strict();
export type CreateDocsImportPreviewInput = z.infer<typeof createDocsImportPreviewInputSchema>;

export const createDocsImportPreviewResponseSchema = z.object({
  /** The secret part of the private link `/import/<token>`. Only this response holds it. */
  token: z.string(),
  import: docsImportSchema,
});
export type CreateDocsImportPreviewResponse = z.infer<typeof createDocsImportPreviewResponseSchema>;

/**
 * `POST /imports/:token/claim`. Needs a session. A repository preview needs the
 * GitHub App on the repository, and a site preview needs `confirmOwnership`.
 */
export const claimDocsImportInputSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    teamId: z.uuid().optional(),
    confirmOwnership: confirmOwnershipSchema,
  })
  .strict();
export type ClaimDocsImportInput = z.infer<typeof claimDocsImportInputSchema>;

/** `POST /projects/:projectId/import/url-check`. */
export const checkDocsImportUrlsInputSchema = z
  .object({
    /** More old URLs, as paths or full URLs, for example from the old sitemap. */
    urls: z.array(z.string().trim().min(1).max(2_000)).max(DOCS_IMPORT_LIMITS.maxExtraUrls).default([]),
  })
  .strict();
export type CheckDocsImportUrlsInput = z.input<typeof checkDocsImportUrlsInputSchema>;

/** `POST /projects/:projectId/import/comparison`. */
export const compareDocsImportInputSchema = z
  .object({
    /** Address of the live docs site. The default is the one of the last comparison. */
    siteUrl: z
      .string()
      .trim()
      .min(1)
      .max(500)
      .transform((value, context) => {
        const siteUrl = parseDocsSiteLink(value);
        if (siteUrl) return siteUrl;
        context.addIssue({ code: "custom", message: "invalid_site_link" });
        return z.NEVER;
      })
      .optional(),
  })
  .strict();
export type CompareDocsImportInput = z.input<typeof compareDocsImportInputSchema>;

/**
 * `GET /projects/:projectId/import`. `import` is null for a project that no
 * import made.
 */
/** Adopt mode: Doxa is the source of the imported docs, and Doxabot keeps them up to date. An adoption is final. */
export const docsImportAdoptionSchema = z.object({
  adoptedAt: z.string(),
  changeScope: docsImportChangeScopeSchema,
  /** False until the first Doxabot run of the adopted site is published. */
  firstRunPublished: z.boolean(),
});
export type DocsImportAdoptionDto = z.infer<typeof docsImportAdoptionSchema>;

/** `POST /projects/:projectId/import/adoption`, and `PATCH` to change the scope later. */
export const adoptDocsImportInputSchema = z.object({ changeScope: docsImportChangeScopeSchema }).strict();
export type AdoptDocsImportInput = z.infer<typeof adoptDocsImportInputSchema>;

/** The answer to `POST /adoption`: the adoption and its first Doxabot run. */
export const adoptDocsImportResponseSchema = z.object({ adoption: docsImportAdoptionSchema, jobId: z.string() });
export type AdoptDocsImportResponse = z.infer<typeof adoptDocsImportResponseSchema>;

/** The answer to `PATCH /adoption`. */
export const updateDocsImportAdoptionResponseSchema = z.object({ adoption: docsImportAdoptionSchema });

export const projectDocsImportSchema = z.object({
  import: docsImportSchema.nullable(),
  /** Null until an owner or admin adopts the site. */
  adoption: docsImportAdoptionSchema.nullable(),
  /** A running "Sync again", or the last one. */
  latestSync: docsImportSchema.nullable(),
  /** True until every old URL opens a page or a redirect. It holds back the DNS record. */
  domainLocked: z.boolean(),
});
export type ProjectDocsImportDto = z.infer<typeof projectDocsImportSchema>;

/** `POST /imports/lookup`. Needs no session. What a pasted link points to, before the import starts. */
export const lookupDocsImportInputSchema = z.object({ link: importLinkSchema }).strict();
export type LookupDocsImportInput = z.infer<typeof lookupDocsImportInputSchema>;

export const docsImportLookupSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("site"),
    tool: docsImportToolSchema,
    /** The start of the docs, which can differ from the pasted page. */
    siteUrl: z.string(),
    /** The name in the docs settings. Null when the site shows none. */
    siteName: z.string().nullable(),
    /** Pages in the page list of the site. Null when the list did not open. */
    pageCount: z.number().int().nonnegative().nullable(),
  }),
  z.object({ kind: z.literal("repository"), repository: z.string(), ref: z.string().nullable(), path: z.string().nullable() }),
]);
export type DocsImportLookupDto = z.infer<typeof docsImportLookupSchema>;

export const lookupDocsImportResponseSchema = z.object({ lookup: docsImportLookupSchema });

/** `POST /projects/import/tool-requests`. Needs a session: "Tell me when it is ready" for a tool that Doxa does not import yet. */
export const requestDocsImportToolInputSchema = z.object({ tool: docsImportSoonToolSchema }).strict();
export type RequestDocsImportToolInput = z.infer<typeof requestDocsImportToolInputSchema>;
