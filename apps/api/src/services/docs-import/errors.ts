import type { DocsImportErrorCode } from "@doxahq/contracts/docs-import";
import { DOCS_IMPORT_LIMITS } from "@doxahq/contracts/docs-import";

const MAX_REPOSITORY_MB = DOCS_IMPORT_LIMITS.maxRepositoryBytes / (1024 * 1024);

/** One sentence for a person, with what to do next. */
const MESSAGES: Record<DocsImportErrorCode, string> = {
  repository_not_found:
    "Doxa cannot find this repository, or this branch of it. Check the link. Install the Doxa GitHub App to import a private repository.",
  repository_app_required: "Install the Doxa GitHub App on this repository. It shows Doxa that you can use the repository, and lets Doxa read it.",
  repository_too_large: `The repository is larger than ${MAX_REPOSITORY_MB} MB unpacked. Move the docs to a smaller repository, then try again.`,
  too_many_files: `The repository has more than ${DOCS_IMPORT_LIMITS.maxFiles.toLocaleString("en-US")} docs files. Import a repository that holds only the docs.`,
  docs_not_found: "Doxa found no GitBook or Mintlify docs in this repository. Link to the docs folder, then try again.",
  docs_tool_unsupported: "Doxa can import GitBook and Mintlify docs. This repository uses another docs tool.",
  docs_site_unreadable: "Doxa cannot open this docs site. Check the address, or paste the GitHub link of the docs.",
  docs_site_blocked:
    "This docs site did not let Doxa read it. If you own the site, allow DoxaImporter in its bot settings, or paste the GitHub link of the docs.",
  ownership_not_confirmed: "Confirm that you own these docs, or that you have the right to copy them, then try again.",
  site_too_large: `This site has more pages than Doxa reads at once (${DOCS_IMPORT_LIMITS.maxSitePages.toLocaleString("en-US")}, or ${DOCS_IMPORT_LIMITS.previewSitePages.toLocaleString("en-US")} for a preview). Sign in, or paste the GitHub link of the docs.`,
  repository_unknown: "This docs site does not name its GitHub repository. Paste the GitHub link of the docs.",
  github_rate_limited: "GitHub limits how often Doxa can read right now. Try again in a few minutes.",
  project_limit_reached: "Your plan has no room for another project. Delete a project or upgrade, then try again.",
  preview_limit_reached: "You reached the number of previews for this hour. Sign in to import without this limit, or try again later.",
  import_expired: "This preview link ended. Import the docs again to get a new one.",
  import_not_ready: "This import is not ready yet. Wait until it finishes.",
  import_already_claimed: "This preview already belongs to an account. Open it in the dashboard.",
  import_in_progress: "An import of this site runs now. Wait until it finishes.",
  import_failed: "The import stopped because of an error on our side. Try again.",
  import_adopted: "Doxa is the source of these docs now, so they no longer sync from the old site.",
  repository_required: "Link the GitHub repository that holds your code first. Doxabot reads it to keep these docs up to date.",
  import_not_adopted: "Let Doxabot keep these docs up to date first.",
};

/** An import problem that a person can read. */
export class DocsImportError extends Error {
  constructor(
    readonly code: DocsImportErrorCode,
    message: string = MESSAGES[code],
  ) {
    super(message);
    this.name = "DocsImportError";
  }
}

/** What the import row stores. An unknown error never shows its text: it can hold internal details. */
export function describeImportFailure(error: unknown): { code: DocsImportErrorCode; message: string } {
  if (error instanceof DocsImportError) return { code: error.code, message: error.message };
  return { code: "import_failed", message: MESSAGES.import_failed };
}
