import { describe, expect, test, vi } from "vitest";

const findFinishedImport = vi.hoisted(() => vi.fn());

vi.mock("../../../src/repositories/docs-imports", () => ({
  DocsImportsRepository: vi.fn(() => ({ findFinishedImport })),
}));

const { isImportDomainLocked } = await import("../../../src/services/docs-import/domain-lock");

const urlCheck = (missingCount: number, acceptedAt?: string) => ({
  checkedAt: "2026-12-24T12:00:00.000Z",
  total: 10,
  missingCount,
  results: [],
  ...(acceptedAt ? { acceptedAt } : {}),
});

describe("isImportDomainLocked", () => {
  test.each([
    ["a project without a finished import", null, false],
    ["old URLs that were not checked", { urlCheck: null }, true],
    ["old URLs that do not resolve", { urlCheck: urlCheck(2) }, true],
    ["missing URLs that a person accepted", { urlCheck: urlCheck(2, "2026-12-24T13:00:00.000Z") }, false],
    ["old URLs that all resolve", { urlCheck: urlCheck(0) }, false],
  ])("%s", async (_name, finished, expected) => {
    findFinishedImport.mockResolvedValue(finished);
    await expect(isImportDomainLocked({} as never, "project-1")).resolves.toBe(expected);
    expect(findFinishedImport).toHaveBeenCalledWith("project-1");
  });
});
