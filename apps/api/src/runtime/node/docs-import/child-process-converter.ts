import path from "node:path";
import type { ConvertInput, ConvertResult } from "@doxahq/docs-import/types";
import { runJobChild } from "@doxahq/utility-kit";
import { z } from "zod";
import type { DocsImportConverter } from "../../../services/docs-import/converter";

// The child shares the memory of the API task. A site of 3,100 pages needs 320 MB.
const HEAP_MB = 768;
const TIMEOUT_MS = 90_000;
const MAX_OUTPUT_BYTES = 200 * 1024 * 1024;

const reportListSchema = z.object({ count: z.number(), items: z.array(z.unknown()) });

/**
 * The child read untrusted files, so its answer is checked for the shape that
 * the import job relies on. The job checks the values itself.
 */
const convertResultSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    site: z.looseObject({
      sections: z.array(z.looseObject({ slug: z.string(), label: z.string(), nodes: z.array(z.looseObject({})) })),
      pages: z.array(
        z.looseObject({ title: z.string(), href: z.string(), sourcePath: z.string(), content: z.string() }),
      ),
      images: z.array(z.object({ sourcePath: z.string() })),
      redirects: z.array(z.object({ from: z.string(), to: z.string() })),
      oldUrls: z.array(z.string()),
      branding: z.looseObject({ name: z.string() }),
      report: z.looseObject({
        pagesToCheck: reportListSchema,
        brokenLinks: reportListSchema,
        missingImages: reportListSchema,
        skipped: reportListSchema,
      }),
    }),
  }),
  z.object({ ok: z.literal(false), code: z.enum(["docs_not_found", "docs_tool_unsupported"]), message: z.string() }),
]);

/** Runs the converter bundle in a locked-down child process. */
export class ChildProcessConverter implements DocsImportConverter {
  constructor(private readonly entry: string) {}

  async convert(input: ConvertInput): Promise<ConvertResult> {
    const outcome = await runJobChild({
      entry: this.entry,
      readDirectory: path.dirname(this.entry),
      heapMb: HEAP_MB,
      timeoutMs: TIMEOUT_MS,
      maxOutputBytes: MAX_OUTPUT_BYTES,
      input: new TextEncoder().encode(JSON.stringify(input)),
    });
    if (!outcome.ok) throw new Error(`The docs converter failed: ${outcome.error.code}. ${outcome.error.message}`);
    return convertResultSchema.parse(outcome.output) as ConvertResult;
  }
}
