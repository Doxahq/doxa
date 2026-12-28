import { compareDocsImportInputSchema, createDocsImportInputSchema, parseDocsSiteLink } from "@doxahq/contracts/docs-import";
import { describe, expect, it } from "vitest";

describe("parseDocsSiteLink", () => {
  it.each([
    ["docs.acme.com", "https://docs.acme.com/"],
    [" http://acme.com/docs/start?x=1#y ", "https://acme.com/docs/start"],
    ["HTTPS://Docs.Acme.COM/A", "https://docs.acme.com/A"],
    ["acme.gitbook.io/handbook", "https://acme.gitbook.io/handbook"],
    ["https://bücher.de/docs", "https://xn--bcher-kva.de/docs"],
    ["acme.github.io/docs", "https://acme.github.io/docs"],
  ])("reads %s", (input, url) => expect(parseDocsSiteLink(input)).toBe(url));

  it.each([
    "", "acme/docs", "docs", "http://localhost:3000", "https://localhost", "https://127.0.0.1/docs", "https://2130706433", "https://[::1]/",
    "https://10.0.0.1.", "https://acme.com:8443", "https://user:pass@acme.com", "ftp://acme.com", "javascript:alert(1)", "file:///etc/passwd",
    "https://metadata.google.internal", "https://printer.local", "https://github.com/acme", "https://gitlab.com/acme/docs", "a b.com",
  ])("refuses %j", (input) => expect(parseDocsSiteLink(input)).toBeNull());
});

it("an import starts from a repository or from the address of the docs", () => {
  const accepts = (repository: string) => createDocsImportInputSchema.safeParse({ repository }).success;
  for (const link of ["acme/docs", "https://github.com/acme/docs/tree/main/docs", "docs.acme.com", "https://acme.com/docs/start"]) expect(accepts(link), link).toBe(true);
  for (const link of ["https://gitlab.com/acme/docs", "http://169.254.169.254/latest", "acme"]) expect(accepts(link), link).toBe(false);
});

it("a comparison takes the address in one form", () => {
  expect(compareDocsImportInputSchema.parse({ siteUrl: "acme.com/docs?x" })).toEqual({ siteUrl: "https://acme.com/docs" });
  expect(compareDocsImportInputSchema.parse({})).toEqual({});
  expect(compareDocsImportInputSchema.safeParse({ siteUrl: "http://localhost" }).success).toBe(false);
});
