import { gzipSync } from "node:zlib";

const BLOCK = 512;

export interface TarEntry {
  path: string;
  content?: string | Uint8Array;
  /** The type flag. `0` is a file, `2` a symbolic link. */
  type?: string;
  /** A size field that does not match the content, as an attacker writes it. */
  claimedSize?: number;
}

export const TEST_COMMIT = "a".repeat(40);

/** A tar as GitHub sends it: a global header with the commit, then one top folder. */
export function githubTar(files: Record<string, string | Uint8Array>, commit = TEST_COMMIT): Uint8Array {
  return tar([
    commitHeader(commit),
    { path: "repo-main/", type: "5" },
    ...Object.entries(files).map(([path, content]) => ({ path: `repo-main/${path}`, content })),
  ]);
}

export function commitHeader(commit: string): TarEntry {
  return { path: "pax_global_header", type: "g", content: paxRecord("comment", commit) };
}

export function tar(entries: readonly TarEntry[]): Uint8Array {
  return Buffer.concat([...entries.map(entryBytes), new Uint8Array(BLOCK * 2)]);
}

export function paxRecord(key: string, value: string): string {
  const body = ` ${key}=${value}\n`;
  let length = Buffer.byteLength(body);
  while (Buffer.byteLength(String(length) + body) !== length) length = Buffer.byteLength(String(length) + body);
  return `${length}${body}`;
}

export function streamOf(bytes: Uint8Array, chunkSize = 700): ReadableStream<Uint8Array> {
  let offset = 0;
  return new ReadableStream({
    pull(controller) {
      if (offset >= bytes.length) return controller.close();
      controller.enqueue(new Uint8Array(bytes.subarray(offset, offset + chunkSize)));
      offset += chunkSize;
    },
  });
}

export function gzipped(bytes: Uint8Array): ArrayBuffer {
  return new Uint8Array(gzipSync(bytes)).buffer;
}

function entryBytes({ path, content = "", type = "0", claimedSize }: TarEntry): Uint8Array {
  const body = typeof content === "string" ? Buffer.from(content) : Buffer.from(content);
  const header = Buffer.alloc(BLOCK);
  header.write(path, 0, 100);
  header.write("0000644\0", 100);
  header.write(`${(claimedSize ?? body.length).toString(8).padStart(11, "0")}\0`, 124);
  header.write("        ", 148);
  header.write(type, 156);
  header.write("ustar\0" + "00", 257);
  const sum = header.reduce((total, byte) => total + byte, 0);
  header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
  return Buffer.concat([header, body, Buffer.alloc((BLOCK - (body.length % BLOCK)) % BLOCK)]);
}
