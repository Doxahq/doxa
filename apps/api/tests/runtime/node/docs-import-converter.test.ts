import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { ChildProcessConverter } from "../../../src/runtime/node/docs-import/child-process-converter";

/** The real child, built as the server build builds it, with the real converter. */

const apiRoot = fileURLToPath(new URL("../../..", import.meta.url));
let folder: string;

beforeAll(async () => {
  // The child may read only its folder, and the temp folder of macOS is a link.
  folder = realpathSync(mkdtempSync(path.join(tmpdir(), "docs-import-converter-")));
  await esbuild.build({
    entryPoints: [path.join(apiRoot, "src/runtime/node/docs-import/converter-child.ts")],
    outfile: path.join(folder, "converter-child.mjs"),
    bundle: true,
    platform: "node",
    format: "esm",
    banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
    logLevel: "silent",
  });
});

afterAll(() => rmSync(folder, { recursive: true, force: true }));

const input = (files: Record<string, string>) => ({ repository: "acme/docs", path: null, files, images: {} });

describe("ChildProcessConverter", () => {
  test("converts a repository in the child", async () => {
    const converter = new ChildProcessConverter(path.join(folder, "converter-child.mjs"));
    const result = await converter.convert(
      input({
        "docs.json": JSON.stringify({ name: "Acme", colors: { primary: "#0a7bff" }, navigation: { groups: [{ group: "Start", pages: ["intro"] }] } }),
        "intro.mdx": "---\ntitle: Intro\n---\n\nHello.",
      }),
    );

    expect(result).toMatchObject({ ok: true, site: { tool: "mintlify", branding: { name: "Acme" } } });
    expect(result.ok && result.site.pages.map(({ href }) => href)).toEqual(["/intro"]);
  });

  test("a repository without docs is an answer, not a crash", async () => {
    const converter = new ChildProcessConverter(path.join(folder, "converter-child.mjs"));
    await expect(converter.convert(input({ "package.json": "{}" }))).resolves.toMatchObject({ ok: false, code: "docs_not_found" });
  });

  test("refuses an answer with another shape", async () => {
    const entry = path.join(folder, "broken.mjs");
    writeFileSync(entry, `process.stdin.resume(); process.stdin.on("end", () => process.stdout.write('{"ok":true,"output":{"ok":true,"site":{}}}'));`);
    await expect(new ChildProcessConverter(entry).convert(input({}))).rejects.toMatchObject({ name: "ZodError" });
  });

  test("a child that crashes rejects", async () => {
    const entry = path.join(folder, "crash.mjs");
    writeFileSync(entry, "process.exit(3);");
    await expect(new ChildProcessConverter(entry).convert(input({}))).rejects.toThrow("The docs converter failed");
  });
});
