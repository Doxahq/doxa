import type { Env } from "../../env";
import type { ReadableRepository } from "../../repositories/docs-imports";
import { GITHUB_API_BASE_URL, githubApiHeaders } from "../doxabot/github-api";
import { createInstallationAccessToken, isLocalInstallation, isLostInstallationAccess } from "../github-app";
import { isGitHubRateLimited } from "../github-rate-limit";
import { repositoryReadScope } from "../repository-read-access";
import { DocsImportError } from "./errors";

const PUBLIC_ARCHIVE_BASE_URL = "https://codeload.github.com";
/** A repository of the largest size downloads in well under this time. */
const DOWNLOAD_TIMEOUT_MS = 120_000;
const MAX_REDIRECTS = 3;
const GITHUB_HOSTS: ReadonlySet<string> = new Set(["api.github.com", "codeload.github.com", "github.com"]);

export interface RepositoryArchiveRequest {
  /** `owner/name`. */
  repository: string;
  ref: string | null;
  /** The repository in the user's GitHub App, or null to read it as a public one. */
  installed: ReadableRepository | null;
}

export interface RepositoryArchiveDownload {
  /** The unpacked tar stream. */
  stream: ReadableStream<Uint8Array>;
  /** Ends the time limit. Call it when the stream is read or dropped. */
  close(): void;
}

export type OpenRepositoryArchive = (request: RepositoryArchiveRequest) => Promise<RepositoryArchiveDownload>;

/**
 * Downloads the archive of one branch, tag or commit. The archive itself names
 * its commit, so one request gives both, and a public read uses none of the
 * hourly GitHub API budget.
 */
export function repositoryArchiveSource(env: Env, fetcher: typeof fetch = fetch): OpenRepositoryArchive {
  return async (request) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(downloadTimeout()), DOWNLOAD_TIMEOUT_MS);
    const close = () => clearTimeout(timer);
    try {
      const { url, headers } = await archiveRequest(env, request);
      const response = await fetchFromGitHub(fetcher, url, headers, controller.signal);
      if (!response.body) throw new DocsImportError("import_failed");
      return { stream: response.body.pipeThrough(gunzip()), close };
    } catch (error) {
      close();
      throw error;
    }
  };
}

/** The reason of the abort, so the request and the stream both fail with it. */
function downloadTimeout(): DocsImportError {
  return new DocsImportError("import_failed", "GitHub sent the repository too slowly. Try again in a few minutes.");
}

async function archiveRequest(env: Env, request: RepositoryArchiveRequest) {
  const { repository, ref, installed } = request;
  if (!installed) {
    return {
      url: `${PUBLIC_ARCHIVE_BASE_URL}/${repository}/tar.gz/${encodeURIComponent(ref ?? "HEAD")}`,
      headers: { "user-agent": "doxa-platform" },
    };
  }
  const scope = isLocalInstallation(installed.installationExternalId) ? null : repositoryReadScope(installed.externalId);
  try {
    const { token } = await createInstallationAccessToken(env, installed.installationExternalId, scope);
    return {
      url: `${GITHUB_API_BASE_URL}/repos/${installed.fullName}/tarball${ref ? `/${encodeURIComponent(ref)}` : ""}`,
      headers: githubApiHeaders(token),
    };
  } catch (error) {
    if (isLostInstallationAccess(error)) throw new DocsImportError("repository_app_required");
    throw error;
  }
}

/** Follows redirects only between GitHub hosts, and never sends the token to a second host. */
async function fetchFromGitHub(
  fetcher: typeof fetch,
  startUrl: string,
  headers: HeadersInit,
  signal: AbortSignal,
): Promise<Response> {
  let url = new URL(startUrl);
  const firstHost = url.host;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (url.protocol !== "https:" || !GITHUB_HOSTS.has(url.host)) break;
    const response = await fetcher(url.toString(), {
      headers: url.host === firstHost ? headers : { "user-agent": "doxa-platform" },
      redirect: "manual",
      signal,
    });
    if (response.ok) return response;
    const location = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
    if (!location) throw await refusal(response);
    await response.body?.cancel();
    url = new URL(location, url);
  }
  throw new DocsImportError("import_failed");
}

async function refusal(response: Response): Promise<DocsImportError> {
  if (response.status === 429 || (await isGitHubRateLimited(response))) return new DocsImportError("github_rate_limited");
  if ([401, 403, 404, 451].includes(response.status)) return new DocsImportError("repository_not_found");
  return new DocsImportError("import_failed", "GitHub did not send the repository. Try again in a few minutes.");
}

function gunzip(): ReadableWritablePair<Uint8Array, Uint8Array> {
  return new DecompressionStream("gzip") as unknown as ReadableWritablePair<Uint8Array, Uint8Array>;
}
