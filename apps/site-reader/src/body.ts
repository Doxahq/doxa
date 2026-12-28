import type { ByteBudget } from "./byte-budget";

export type BodyRead = { ok: true; bytes: Uint8Array } | { ok: false; reason: "too_large" | "no_answer" };

export interface BodyLimits {
  /** Bytes of this body. */
  limit: number;
  /** `fail`: a larger body is `too_large`. `truncate`: keep the first `limit` bytes. */
  overLimit: "fail" | "truncate";
  budget: ByteBudget;
  /** Aborts the read, for the request timeout. */
  signal: AbortSignal;
}

const ABORTED = Symbol("aborted");

/**
 * Reads a body with a running count, and stops at the limit without reading
 * the rest. A declared length above the limit fails before the first byte.
 */
export async function readBody(response: Response, limits: BodyLimits): Promise<BodyRead> {
  const declared = Number(response.headers.get("content-length") ?? Number.NaN);
  if (limits.overLimit === "fail" && Number.isFinite(declared) && declared > limits.limit) {
    await discardBody(response);
    return { ok: false, reason: "too_large" };
  }
  if (!response.body) return { ok: true, bytes: new Uint8Array(0) };

  const reader = response.body.getReader();
  const aborted = abortPromise(limits.signal);
  const chunks: Uint8Array[] = [];
  let count = 0;
  const stop = async (result: BodyRead): Promise<BodyRead> => {
    limits.budget.release(count);
    await reader.cancel().catch(() => undefined);
    return result;
  };

  for (;;) {
    let next: ReadableStreamReadResult<Uint8Array> | typeof ABORTED;
    try {
      next = await Promise.race([reader.read(), aborted]);
    } catch {
      return stop({ ok: false, reason: "no_answer" });
    }
    if (next === ABORTED) return stop({ ok: false, reason: "no_answer" });
    if (next.done) break;

    const room = limits.limit - count;
    const over = next.value.byteLength > room;
    if (over && limits.overLimit === "fail") return stop({ ok: false, reason: "too_large" });
    const chunk = over ? next.value.subarray(0, room) : next.value;
    if (!limits.budget.take(chunk.byteLength)) return stop({ ok: false, reason: "too_large" });
    count += chunk.byteLength;
    chunks.push(chunk);
    if (over) {
      await reader.cancel().catch(() => undefined);
      break;
    }
  }
  return { ok: true, bytes: joinChunks(chunks, count) };
}

/** Frees the connection of an answer whose body the reader does not need. */
export async function discardBody(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined);
}

function abortPromise(signal: AbortSignal): Promise<typeof ABORTED> {
  return new Promise((resolve) => {
    if (signal.aborted) resolve(ABORTED);
    else signal.addEventListener("abort", () => resolve(ABORTED), { once: true });
  });
}

/** One new buffer, so a result never shares memory with a larger chunk. */
function joinChunks(chunks: readonly Uint8Array[], count: number): Uint8Array {
  const bytes = new Uint8Array(count);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}
