import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { ChildProcessComparer } from "../../../src/runtime/node/docs-import/child-process-comparer";

/** The real child, built as the server build builds it, with the real comparer. */

const apiRoot = fileURLToPath(new URL("../../..", import.meta.url));
let folder: string;

beforeAll(async () => {
  // The child may read only its folder, and the temp folder of macOS is a link.
  folder = realpathSync(mkdtempSync(path.join(tmpdir(), "docs-import-comparer-")));
  await esbuild.build({
    entryPoints: [path.join(apiRoot, "src/runtime/node/docs-import/compare-child.ts")],
    outfile: path.join(folder, "compare-child.mjs"),
    bundle: true,
    platform: "node",
    format: "esm",
    banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
    logLevel: "silent",
  });
});

afterAll(() => rmSync(folder, { recursive: true, force: true }));

const input = (...html: string[]) => ({
  site: { origin: "https://acme.com", basePath: "" },
  redirects: {},
  pages: html.map((page) => ({ liveUrl: "https://acme.com/a", html: page, source: "---\ntitle: A\n---\n\nText" })),
});
const child = (name: string, source: string) => {
  const entry = path.join(folder, name);
  writeFileSync(entry, source);
  return new ChildProcessComparer(entry);
};

describe("ChildProcessComparer", () => {
  test("compares pages in the child", async () => {
    const comparer = new ChildProcessComparer(path.join(folder, "compare-child.mjs"));
    const page = (text: string) => `<div id="content-area"><h1>A</h1><p>${text}</p></div>`;
    await expect(comparer.compare(input(page("Text"), page("Other"), "<p>Text</p>"))).resolves.toEqual([
      [],
      [{ kind: "text", side: "live", detail: "Other" }, { kind: "text", side: "doxa", detail: "Text" }],
      null,
    ]);
  });

  test("refuses an answer with another shape, or without a page", async () => {
    const answer = (output: string) => `process.stdin.resume(); process.stdin.on("end", () => process.stdout.write('{"ok":true,"output":${output}}'));`;
    await expect(child("shape.mjs", answer('[[{"kind":"script"}]]')).compare(input("x"))).rejects.toMatchObject({ name: "ZodError" });
    await expect(child("short.mjs", answer("[]")).compare(input("x"))).rejects.toThrow("left out a page");
  });

  test("a child that crashes rejects", async () => {
    await expect(child("crash.mjs", "process.exit(3);").compare(input("x"))).rejects.toThrow("The docs comparer failed");
  });
});
