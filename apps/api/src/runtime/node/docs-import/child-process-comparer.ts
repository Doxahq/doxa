import path from "node:path";
import { docsImportDifferenceSchema } from "@doxahq/contracts/docs-import";
import type { ComparePagesInput, ComparePagesResult } from "@doxahq/docs-import/compare";
import { runJobChild } from "@doxahq/utility-kit";
import { z } from "zod";
import type { DocsPageComparer } from "../../../services/docs-import/page-comparer";

const HEAP_MB = 384;
const TIMEOUT_MS = 60_000;
const MAX_OUTPUT_BYTES = 20 * 1024 * 1024;

/** The child read untrusted HTML, so its answer is checked before a person sees it. */
const resultSchema = z.array(z.array(docsImportDifferenceSchema).nullable());

/** Runs the comparer bundle in a locked-down child process. */
export class ChildProcessComparer implements DocsPageComparer {
  constructor(private readonly entry: string) {}

  async compare(input: ComparePagesInput): Promise<ComparePagesResult> {
    const outcome = await runJobChild({
      entry: this.entry,
      readDirectory: path.dirname(this.entry),
      heapMb: HEAP_MB,
      timeoutMs: TIMEOUT_MS,
      maxOutputBytes: MAX_OUTPUT_BYTES,
      input: new TextEncoder().encode(JSON.stringify(input)),
    });
    if (!outcome.ok) throw new Error(`The docs comparer failed: ${outcome.error.code}. ${outcome.error.message}`);
    const result = resultSchema.parse(outcome.output);
    if (result.length !== input.pages.length) throw new Error("The docs comparer left out a page.");
    return result;
  }
}
