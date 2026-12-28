import { DOCS_IMPORT_LIMITS } from "@doxahq/contracts/docs-import";
import { describe, expect, test } from "vitest";
import { readRepositoryFiles } from "../../../src/services/docs-import/repository-files";
import { readTar, TarFormatError, TarTooLargeError } from "../../../src/services/docs-import/tar-reader";
import { commitHeader, githubTar, paxRecord, streamOf, tar, TEST_COMMIT } from "../../support/tar-archive";

const always = async () => true;

async function read(archive: Uint8Array) {
  const result = await readRepositoryFiles(streamOf(archive), always);
  if (!result) throw new Error("Expected files.");
  return result;
}

describe("readTar", () => {
  async function paths(archive: Uint8Array, maxBytes = 1_000_000) {
    const found: string[] = [];
    for await (const file of readTar(streamOf(archive), { maxBytes }).files()) found.push(file.path);
    return found;
  }

  test("reads long names from both header kinds and skips unread bodies", async () => {
    const long = `${"deep/".repeat(40)}page.md`;
    const archive = tar([
      { path: "x", type: "x", content: paxRecord("path", long) },
      { path: "short", content: "one" },
      { path: "././@LongLink", type: "L", content: `${long}2\0` },
      { path: "short", content: "x".repeat(1_500) },
      { path: "last.md", content: "" },
    ]);
    await expect(paths(archive)).resolves.toEqual([long, `${long}2`, "last.md"]);
  });

  test("leaves out links, devices and folders", async () => {
    const archive = tar([
      { path: "link", type: "2" },
      { path: "hard", type: "1" },
      { path: "device", type: "3" },
      { path: "folder/", type: "5" },
      { path: "file", content: "a" },
    ]);
    await expect(paths(archive)).resolves.toEqual(["file"]);
  });

  test("stops at the byte limit, also when only the size field is large", async () => {
    await expect(paths(tar([{ path: "big", content: "x".repeat(5_000) }]), 2_000)).rejects.toBeInstanceOf(TarTooLargeError);
    await expect(paths(tar([{ path: "lie", claimedSize: 900_000 }]), 2_000)).rejects.toBeInstanceOf(TarTooLargeError);
  });

  test("refuses a cut archive and a damaged header", async () => {
    const archive = tar([{ path: "file", content: "x".repeat(2_000) }]);
    await expect(paths(archive.subarray(0, 900))).rejects.toBeInstanceOf(TarFormatError);
    const damaged = new Uint8Array(archive);
    damaged[0] = 1;
    await expect(paths(damaged)).rejects.toBeInstanceOf(TarFormatError);
  });
});

describe("readRepositoryFiles", () => {
  test("keeps docs text and images with their repository paths", async () => {
    const png = new Uint8Array([137, 80, 78, 71]);
    const result = await read(
      githubTar({ "docs/README.md": "# Hi", "docs/a.png": png, "src/index.ts": "code", "node_modules/x/README.md": "no" }),
    );
    expect(result.commit).toBe(TEST_COMMIT);
    expect({ ...result.files }).toEqual({ "docs/README.md": "# Hi" });
    expect([...result.images]).toEqual([["docs/a.png", png]]);
    // A link in the docs can open such a file on GitHub.
    expect(result.otherFiles).toEqual(["src/index.ts", "node_modules/x/README.md"]);
  });

  test("never returns a path that leaves the repository", async () => {
    const result = await read(
      tar([
        commitHeader(TEST_COMMIT),
        ...["repo/../../etc/a.md", "repo//b.md", "repo/./c.md", "repo/d\\e.md", "repo/ok.md"].map((path) => ({ path, content: "x" })),
        { path: "repo/link.md", type: "2" },
      ]),
    );
    expect(Object.keys(result.files)).toEqual(["ok.md"]);
  });

  test("a file named __proto__.md or a folder named __proto__ stays a normal key", async () => {
    const result = await read(githubTar({ "__proto__.md": "x", "__proto__/a.md": "y" }));
    expect(Object.keys(result.files)).toEqual(["__proto__.md", "__proto__/a.md"]);
  });

  test("skips a page above 1 MB and keeps a large API spec", async () => {
    const large = "x".repeat(1024 * 1024 + 1);
    const result = await read(githubTar({ "big.md": large, "openapi.json": large, "ok.md": "x" }));
    expect(Object.keys(result.files)).toEqual(["openapi.json", "ok.md"]);
    expect(result.otherFiles).toEqual(["big.md"]);
  });

  test("refuses too many docs files, but does not count code", async () => {
    const files = (count: number, extension: string) =>
      Object.fromEntries(Array.from({ length: count }, (_, index) => [`f${index}.${extension}`, ""]));
    await expect(read(githubTar({ ...files(DOCS_IMPORT_LIMITS.maxFiles + 1, "go"), "a.md": "x" }))).resolves.toBeDefined();
    await expect(read(githubTar(files(DOCS_IMPORT_LIMITS.maxFiles + 1, "md")))).rejects.toMatchObject({ code: "too_many_files" });
  });

  test("stops before the first file when the caller does not want this commit", async () => {
    const asked: string[] = [];
    const result = await readRepositoryFiles(streamOf(githubTar({ "a.md": "x" })), async (commit) => {
      asked.push(commit);
      return false;
    });
    expect(result).toBeNull();
    expect(asked).toEqual([TEST_COMMIT]);
  });

  test("refuses an archive without a commit, and an empty repository", async () => {
    await expect(read(tar([{ path: "repo/a.md", content: "x" }]))).rejects.toMatchObject({ code: "import_failed" });
    await expect(read(tar([commitHeader(TEST_COMMIT)]))).rejects.toMatchObject({ code: "docs_not_found" });
  });
});
