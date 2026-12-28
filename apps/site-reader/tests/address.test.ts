import { describe, expect, test } from "vitest";

import { readableUrl } from "../src/address";

/** SECURITY REGRESSION GUARDRAIL: the addresses that the site reader opens. */

describe("readableUrl", () => {
  test.each([
    "https://docs.example.com/guide",
    "https://acme.mintlify.app/",
    "https://docs.xn--80ak6aa92e.com/a",
    "https://sub_domain.acme.io/x?y=1",
  ])("accepts the public https address %s", (input) => {
    expect(readableUrl(input)?.protocol).toBe("https:");
  });

  test.each([
    ["http", "http://docs.acme.com/"],
    ["another scheme", "ftp://docs.acme.com/"],
    ["a file URL", "file:///etc/passwd"],
    ["a user", "https://user@docs.acme.com/"],
    ["a password", "https://user:secret@docs.acme.com/"],
    ["a port", "https://docs.acme.com:8443/"],
    ["a port that is not a number", "https://docs.acme.com:443x/"],
    ["an IPv4 address", "https://169.254.169.254/latest/meta-data/"],
    ["an IPv4 address in hex", "https://0xa9fea9fe/"],
    ["an IPv6 address", "https://[::1]/"],
    ["localhost", "https://localhost/"],
    ["a localhost name", "https://api.localhost/"],
    [".local", "https://printer.local/"],
    [".internal", "https://metadata.google.internal/"],
    [".test", "https://docs.acme.test/"],
    [".onion", "https://abc.onion/"],
    ["a name with one label", "https://intranet/"],
    ["a last label with digits", "https://docs.acme.c0m/"],
    ["not a URL", "docs acme com"],
    ["a too long address", `https://docs.acme.com/${"a".repeat(5000)}`],
  ])("refuses %s", (_name, input) => {
    expect(readableUrl(input)).toBeNull();
  });

  test("drops the fragment, which the reader never sends", () => {
    expect(readableUrl("https://docs.acme.com/a#part")?.href).toBe("https://docs.acme.com/a");
  });
});
