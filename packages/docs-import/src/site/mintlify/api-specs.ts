import type { DocsImportReportItem } from "@doxahq/contracts/docs-import";

import { looksLikeSpec } from "../../openapi/spec";
import { basename, dirname, joinPath } from "../../repository";
import type { SiteFetcher, SiteFetchFailure, SiteTextResult } from "../fetcher";
import { pageAddress, type SiteLocation } from "./addresses";

/** The specs of a site with the files that their `$ref`s name. One docs site has a few. */
export const MAX_SPEC_FILES = 20;
/** A `$ref` file can name more files. This many steps of them are read. */
const MAX_REFERENCE_STEPS = 3;

/**
 * A relative path of a JSON or YAML file that stays in the repository. Not a
 * config file: the converter takes every `docs.json` and `mint.json` for docs.
 */
const SPEC_PATH = /^(?!.*(?:^|\/)\.{1,2}(?:\/|$))[\w.~@+-]+(?:\/[\w.~@+-]+){0,30}\.(?:json|ya?ml)$/i;
const CONFIG_NAME = /^(?:docs|mint)\.json$/i;
/** `"$ref": "schemas/user.json#/User"` in JSON, `$ref: ./user.yaml` in YAML: the file part. */
const REFERENCE = /["']?\$ref["']?\s*:\s*["']?([^"'#\s,}]+)/g;

type SpecFailure = Exclude<SiteFetchFailure, "blocked"> | "not_a_spec";
/** A spec that a page names, or a file that a spec names. */
type SpecFileKind = "spec" | "part";
type Blocked = { ok: false; reason: "blocked" };

const REASONS: Readonly<Record<SpecFailure, string>> = {
  not_found: "The site answered that this API file does not exist",
  robots: "The robots.txt of the site does not let Doxa read this API file",
  too_large: "This API file is larger than Doxa reads",
  no_answer: "The site did not send this API file in time",
  http_error: "The site answered with an error for this API file",
  not_a_spec: "The site sent a file that is not an OpenAPI file",
};

export type SpecFilesResult =
  /** `files` by repository path, as the converter reads them. */
  | { ok: true; files: Record<string, string>; skipped: DocsImportReportItem[] }
  | Blocked;

/**
 * Mintlify builds each API page from an OpenAPI file of the repository, and
 * it serves the file at its path below the base path. The reader downloads
 * the specs, then the files that their `$ref`s name, so the converter makes
 * the endpoint pages as it does for the repository.
 */
export async function readSpecFiles(specs: Iterable<string>, location: SiteLocation, fetcher: SiteFetcher): Promise<SpecFilesResult> {
  const reader = new SpecFileReader(location, fetcher);
  let wanted = [...new Set(specs)].filter(isSpecPath);
  for (let step = 0; wanted.length > 0 && step <= MAX_REFERENCE_STEPS; step += 1) {
    const answer = await reader.read(wanted, step === 0 ? "spec" : "part");
    if (!answer.ok) return answer;
    wanted = answer.references;
  }
  reader.skipTooDeep(wanted);
  return { ok: true, files: reader.files, skipped: reader.skipped };
}

/** True for a path that the reader can keep as a spec file. */
export function isSpecPath(path: string): boolean {
  return SPEC_PATH.test(path) && !CONFIG_NAME.test(basename(path));
}

class SpecFileReader {
  readonly files: Record<string, string> = {};
  readonly skipped: DocsImportReportItem[] = [];
  private readonly seen = new Set<string>();
  private readonly location: SiteLocation;
  private readonly fetcher: SiteFetcher;

  constructor(location: SiteLocation, fetcher: SiteFetcher) {
    this.location = location;
    this.fetcher = fetcher;
  }

  /** Reads the paths that it did not read yet. `references` are the new files that they name. */
  async read(paths: readonly string[], kind: SpecFileKind): Promise<{ ok: true; references: string[] } | Blocked> {
    const fresh = this.unread(paths);
    const batch = fresh.slice(0, MAX_SPEC_FILES - this.seen.size);
    if (fresh.length > batch.length) this.skipFiles(fresh.length - batch.length, `The API specs of the site name more than ${MAX_SPEC_FILES} files, so these were not copied.`);
    for (const path of batch) this.seen.add(path);
    if (batch.length === 0) return { ok: true, references: [] };

    const answers = await this.fetcher.text(batch.map((path) => pageAddress(this.location, `/${path}`)));
    const references: string[] = [];
    for (const [index, path] of batch.entries()) {
      const answer = answers[index];
      if (answer && !answer.ok && answer.reason === "blocked") return { ok: false, reason: "blocked" };
      const file = checkAnswer(answer, kind);
      if (!file.ok) {
        this.skip(path, kind, file.failure);
        continue;
      }
      this.files[path] = file.body;
      references.push(...referencedFiles(file.body, path));
    }
    return { ok: true, references };
  }

  private skip(path: string, kind: SpecFileKind, failure: SpecFailure): void {
    const effect = kind === "spec" ? "so its endpoint pages have no fields." : "so some fields of the endpoints in it are missing.";
    this.skipped.push({ sourcePath: path, href: null, detail: path, message: `${REASONS[failure]}, ${effect}` });
  }

  /** Notes the files that the last step named: the reader does not follow `$ref`s deeper. */
  skipTooDeep(paths: readonly string[]): void {
    const left = this.unread(paths).length;
    if (left > 0) this.skipFiles(left, `The API specs name these files more than ${MAX_REFERENCE_STEPS} \`$ref\` steps deep, so they were not copied.`);
  }

  private unread(paths: readonly string[]): string[] {
    return [...new Set(paths)].filter((path) => !this.seen.has(path));
  }

  private skipFiles(count: number, message: string): void {
    this.skipped.push({ sourcePath: "docs.json", href: null, detail: `${count} API ${count === 1 ? "file" : "files"}`, message });
  }
}

/** The text of a file that the converter can read, or why the answer is not one. */
function checkAnswer(answer: SiteTextResult | undefined, kind: SpecFileKind): { ok: true; body: string } | { ok: false; failure: SpecFailure } {
  if (!answer) return { ok: false, failure: "no_answer" };
  if (!answer.ok) return { ok: false, failure: answer.reason === "blocked" ? "http_error" : answer.reason };
  // A site can answer a missing file with an HTML page. A part of a spec is JSON or YAML, never HTML.
  const isReadable = kind === "spec" ? looksLikeSpec(answer.body) : !/^\s*</.test(answer.body);
  return isReadable ? { ok: true, body: answer.body } : { ok: false, failure: "not_a_spec" };
}

/** The relative files that the `$ref`s of a spec file name, as the converter resolves them. */
function referencedFiles(body: string, file: string): string[] {
  const found = new Set<string>();
  for (const [, target = ""] of body.matchAll(REFERENCE)) {
    if (/^[a-z][a-z\d+.-]*:|^\/\//i.test(target)) continue;
    const path = joinPath(dirname(file), target);
    if (path !== null && path !== file && isSpecPath(path)) found.add(path);
  }
  return [...found];
}
