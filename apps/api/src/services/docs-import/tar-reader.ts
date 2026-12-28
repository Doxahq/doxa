const BLOCK = 512;
const PAX_MAX_BYTES = 1024 * 1024;

/** One regular file of the archive. Read or skip its body before the next entry. */
export interface TarFile {
  /** The path as stored, with the top folder that GitHub adds. */
  path: string;
  size: number;
  /** The whole body. */
  read(): Promise<Uint8Array>;
}

export interface TarArchive {
  /** The commit that `git archive` writes into the global header, or null. */
  commit(): string | null;
  /** The files in archive order. Links, devices and folders are left out. */
  files(): AsyncGenerator<TarFile>;
}

export class TarFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TarFormatError";
  }
}

/** The archive has more unpacked bytes than the reader accepts. */
export class TarTooLargeError extends Error {
  constructor() {
    super("The archive is too large.");
    this.name = "TarTooLargeError";
  }
}

/**
 * Reads a tar stream with web streams only, so the same code runs on Node and
 * in the local Worker. It holds one file at a time and counts every byte, so
 * a small archive that unpacks without end stops at `maxBytes`.
 */
export function readTar(stream: ReadableStream<Uint8Array>, options: { maxBytes: number }): TarArchive {
  const source = new ByteSource(stream, options.maxBytes);
  let commit: string | null = null;

  async function* files(): AsyncGenerator<TarFile> {
    let nextPath: string | null = null;
    let nextSize: number | null = null;
    try {
      for (;;) {
        const header = await source.take(BLOCK);
        if (header === null || header.every((byte) => byte === 0)) return;
        verifyChecksum(header);
        const type = String.fromCharCode(header[156] ?? 0);
        const storedSize = nextSize ?? readNumber(header, 124, 12);

        if (type === "x" || type === "g" || type === "L") {
          if (storedSize > PAX_MAX_BYTES) throw new TarFormatError("An archive header is too large.");
          const body = await source.takeAll(storedSize);
          await source.skip(padding(storedSize));
          if (type === "L") {
            nextPath = cString(body, 0, body.length);
            continue;
          }
          const records = readPaxRecords(body);
          if (type === "g") {
            commit ??= records.get("comment") ?? null;
          } else {
            nextPath = records.get("path") ?? null;
            const size = records.get("size");
            nextSize = size !== undefined && /^\d{1,15}$/.test(size) ? Number(size) : null;
          }
          continue;
        }

        const path = nextPath ?? storedPath(header);
        nextPath = null;
        nextSize = null;
        // A link has no body, whatever its size field says.
        const size = type === "0" || type === "\0" || type === "7" ? storedSize : /[1-6]/.test(type) ? 0 : storedSize;
        let isRead = false;
        if (type === "0" || type === "\0") {
          yield {
            path,
            size,
            read: async () => {
              isRead = true;
              return source.takeAll(size);
            },
          };
        }
        if (!isRead) await source.skip(size);
        await source.skip(padding(size));
      }
    } finally {
      await source.cancel();
    }
  }

  return { commit: () => commit, files };
}

/** Pulls exact byte counts from a stream of chunks of any size. */
class ByteSource {
  private readonly reader;
  private chunk: Uint8Array = new Uint8Array(0);
  private offset = 0;
  private total = 0;

  constructor(
    stream: ReadableStream<Uint8Array>,
    private readonly maxBytes: number,
  ) {
    this.reader = stream.getReader();
  }

  /** `length` bytes, or null at the end of the stream. */
  async take(length: number): Promise<Uint8Array | null> {
    const out = new Uint8Array(length);
    let filled = 0;
    while (filled < length) {
      if (!(await this.fill())) {
        if (filled === 0) return null;
        throw new TarFormatError("The archive ends too early.");
      }
      const part = this.chunk.subarray(this.offset, this.offset + length - filled);
      out.set(part, filled);
      filled += part.length;
      this.offset += part.length;
    }
    return out;
  }

  async takeAll(length: number): Promise<Uint8Array> {
    // Checked before the buffer exists: the size field is not trusted.
    if (length > this.maxBytes) throw new TarTooLargeError();
    if (length === 0) return new Uint8Array(0);
    const bytes = await this.take(length);
    if (bytes === null) throw new TarFormatError("The archive ends too early.");
    return bytes;
  }

  async skip(length: number): Promise<void> {
    if (length > this.maxBytes) throw new TarTooLargeError();
    let left = length;
    while (left > 0) {
      if (!(await this.fill())) throw new TarFormatError("The archive ends too early.");
      const step = Math.min(left, this.chunk.length - this.offset);
      this.offset += step;
      left -= step;
    }
  }

  async cancel(): Promise<void> {
    await this.reader.cancel().catch(() => undefined);
  }

  private async fill(): Promise<boolean> {
    while (this.offset >= this.chunk.length) {
      const { done, value } = await this.reader.read();
      if (done) return false;
      this.total += value.length;
      if (this.total > this.maxBytes) throw new TarTooLargeError();
      this.chunk = value;
      this.offset = 0;
    }
    return true;
  }
}

function padding(size: number): number {
  return (BLOCK - (size % BLOCK)) % BLOCK;
}

function storedPath(header: Uint8Array): string {
  const name = cString(header, 0, 100);
  const isUstar = cString(header, 257, 5) === "ustar";
  const prefix = isUstar ? cString(header, 345, 155) : "";
  return prefix ? `${prefix}/${name}` : name;
}

function cString(bytes: Uint8Array, start: number, length: number): string {
  const field = bytes.subarray(start, start + length);
  const end = field.indexOf(0);
  return new TextDecoder().decode(end < 0 ? field : field.subarray(0, end));
}

function readNumber(bytes: Uint8Array, start: number, length: number): number {
  // GNU tar stores a size above 8 GB in binary. No import is that large.
  if ((bytes[start] ?? 0) & 0x80) throw new TarTooLargeError();
  const text = cString(bytes, start, length).trim();
  if (text === "") return 0;
  if (!/^[0-7]+$/.test(text)) throw new TarFormatError("The archive has an invalid number.");
  return Number.parseInt(text, 8);
}

function verifyChecksum(header: Uint8Array): void {
  let sum = 0;
  for (let index = 0; index < BLOCK; index++) {
    sum += index >= 148 && index < 156 ? 32 : (header[index] ?? 0);
  }
  if (sum !== readNumber(header, 148, 8)) throw new TarFormatError("The archive has an invalid header.");
}

/** Records of the form `<length> <key>=<value>\n`, where the length counts itself. */
function readPaxRecords(body: Uint8Array): Map<string, string> {
  const records = new Map<string, string>();
  const decoder = new TextDecoder();
  let offset = 0;
  while (offset < body.length) {
    const space = body.indexOf(32, offset);
    const length = space < 0 ? Number.NaN : Number(decoder.decode(body.subarray(offset, space)));
    if (!Number.isSafeInteger(length) || length <= space - offset || offset + length > body.length) {
      throw new TarFormatError("The archive has an invalid header record.");
    }
    const record = decoder.decode(body.subarray(space + 1, offset + length - 1));
    const separator = record.indexOf("=");
    if (separator > 0) records.set(record.slice(0, separator), record.slice(separator + 1));
    offset += length;
  }
  return records;
}
