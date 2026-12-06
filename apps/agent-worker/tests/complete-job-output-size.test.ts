import { completeJobOutputInputSchema } from "@doxahq/contracts";
import { describe, expect, test } from "vitest";

describe("the output of a large run", () => {
  test("reports the sources and flags of any number of pages", () => {
    const hrefs = Array.from({ length: 2_000 }, (_, index) => `/page-${index + 1}`);

    const { success, error } = completeJobOutputInputSchema.safeParse({
      publicationMode: "publish",
      versionId: "11111111-1111-4111-8111-111111111111",
      artifactPrefix: "sites/site-1/versions/version-1",
      manifestPath: "sites/site-1/versions/version-1/manifest.json",
      generationStatePrefix: "sites/site-1/state/version-1",
      sourceRevision: "a".repeat(40),
      sourceTreeHash: "b".repeat(40),
      baselineVersionId: null,
      generatorFingerprint: "doxabot-v2",
      changedSourceCount: 1,
      regeneratedPageCount: hrefs.length,
      reusedPageCount: 0,
      pageSources: hrefs.map((href) => ({ href, paths: ["src/index.ts"] })),
    });

    expect(error?.issues).toBeUndefined();
    expect(success).toBe(true);
  });
});
