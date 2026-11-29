import type { DocsChatSession } from "@doxahq/billing";
import {
  DOCS_CHAT_LIMITS,
  DOCS_CHAT_PROBLEM_CONTENT_TYPE,
  type DocsChatContext,
  type DocsChatFallbackReason,
  type DocsChatProblem,
  type DocsChatStreamEvent,
} from "@doxahq/contracts/docs-chat";
import { docsChatContextSchema, docsChatRequestSchema, type ParsedDocsChatRequest } from "@doxahq/contracts/docs-chat-schemas";
import {
  emitAnswerText,
  encodeDocsChatEvent,
  fallbackText,
  matchRules,
  runDocsChat,
  type DocsChatContent,
  type DocsChatResult,
  type DocsChatSearchHit,
} from "@doxahq/docs-chat";
import type { Provider } from "@doxahq/agent/core";
import type { SearchReader } from "@doxahq/docs-search/providers";

import type { DocsChatLogEntry, DocsChatLogRepository } from "../../repositories/docs-chat-log";
import type { DocsChatRepository, DocsChatUsageOutcome, DocsChatUsageRecord } from "../../repositories/docs-chat";
import type { DocsContentStore } from "../docs-content/store";
import { billingOutcomeOf, utcDay, type DocsChatBillingGate, type DocsChatCapReservation } from "./billing";
import { createDocsChatContent } from "./content";
import type { DocsChatSiteContext, DocsChatSiteLoader } from "./site-context";

export interface DocsChatServiceDeps {
  sites: Pick<DocsChatSiteLoader, "load">;
  /** Null when this deployment has no search key: chat answers with a fallback. */
  searchReader: SearchReader | null;
  store: Pick<DocsContentStore, "read">;
  billing: Pick<DocsChatBillingGate, "admit" | "pricePerAnswer">;
  usage: Pick<DocsChatRepository, "recordAnswer">;
  /** Null when question logging is off. */
  log: Pick<DocsChatLogRepository, "log"> | null;
  /** Null when this deployment cannot reach the model. */
  provider: () => Promise<Provider | null>;
  visitorHash: (siteId: string, clientKey: string) => Promise<string>;
  now: () => Date;
  /** Keeps work alive after the response, for example on shutdown. */
  waitUntil: (work: Promise<unknown>) => void;
}

/** The facts of one answer, for the counters and the log. */
interface AnswerRecord {
  outcome: DocsChatUsageOutcome;
  answer: string;
  scope?: string;
  fallbackReason?: DocsChatFallbackReason;
  citations: { title: string; href: string }[];
  creditsCharged: number;
  /** The price when the answer counts against the caps, else 0. */
  creditsUsed: number;
  modelCostUsd: number;
  /** What admission reserved against the caps. Absent when nothing was reserved. */
  reservation?: DocsChatCapReservation;
}

/**
 * Answers one docs chat question as a server-sent event stream.
 *
 * SECURITY: the site comes only from `context`, which the dispatcher made from
 * the resolved docs host and the edge passed on with the origin key. The
 * request body can only hold questions.
 */
export async function answerDocsChat(
  input: { context: unknown; body: unknown; signal: AbortSignal },
  deps: DocsChatServiceDeps,
): Promise<Response> {
  const context = docsChatContextSchema.safeParse(input.context);
  if (!context.success) return docsChatProblem(400, { code: "invalid_request", title: "The chat context is not valid." });
  const request = docsChatRequestSchema.safeParse(input.body);
  if (!request.success) return docsChatProblem(400, { code: "invalid_request", title: "Send at most 2,000 characters per question." });

  const site = await deps.sites.load(context.data.siteId);
  if (!site?.chatOn) return docsChatProblem(403, { code: "chat_off", title: "Chat is not available on this site." });

  const stream = new TransformStream<string, string>();
  const writer = stream.writable.getWriter();
  let finished = false;
  const emit = (event: DocsChatStreamEvent) => {
    if (event.type === "RUN_FINISHED") finished = true;
    // A reader who left closes the stream; the answer still ends and settles.
    writer.write(encodeDocsChatEvent(event)).catch(() => {});
  };
  const answerInput: AnswerInput = {
    answerId: crypto.randomUUID(),
    site,
    context: context.data,
    request: request.data,
    signal: input.signal,
    emit,
  };
  const work = answer(answerInput, deps)
    .catch((cause: unknown) => {
      console.error(JSON.stringify({ event: "docs_chat_failed", siteId: context.data.siteId, errorClass: errorName(cause) }));
      // After RUN_FINISHED the reader already has the answer: one end event only.
      if (!finished) emit({ type: "RUN_ERROR", error: { code: "internal", message: "The assistant ran into a problem." } });
    })
    .finally(() => writer.close().catch(() => {}));
  deps.waitUntil(work);

  return new Response(stream.readable.pipeThrough(new TextEncoderStream()), {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store, no-transform",
      "content-encoding": "identity",
      "x-accel-buffering": "no",
    },
  });
}

interface AnswerInput {
  /**
   * The id of this answer: the billing subject, the usage settlement key and
   * the log message id. It makes each of these writes idempotent.
   */
  answerId: string;
  site: DocsChatSiteContext;
  context: DocsChatContext;
  request: ParsedDocsChatRequest;
  signal: AbortSignal;
  emit: (event: DocsChatStreamEvent) => void;
}

async function answer(input: AnswerInput, deps: DocsChatServiceDeps): Promise<void> {
  const startedAt = deps.now();
  const record = await decideAndAnswer(input, deps);
  const latencyMs = deps.now().getTime() - startedAt.getTime();
  await recordAnswer(input, record, latencyMs, deps);
}

/** The owner's reply rule, a fallback, or a model answer, in that order. */
async function decideAndAnswer(input: AnswerInput, deps: DocsChatServiceDeps): Promise<AnswerRecord> {
  const { site, request, emit } = input;
  const question = request.messages.at(-1)!.content;

  const reply = matchRules(question, site.site.rules).reply;
  if (reply) return streamFixed(emit, reply.text, "answered");

  const indexKey = site.live.chatIndexKey;
  const content =
    indexKey && deps.searchReader
      ? createDocsChatContent({ context: site, reader: deps.searchReader, indexKey, store: deps.store })
      : null;

  // The plan and the caps first: a site without chat in its plan never gets an
  // index, and its readers must not wait for one.
  const admission = await deps.billing.admit(site.live, input.answerId);
  if (admission.kind === "fallback") return streamFallback(input, admission.reason, content);
  const { reservation } = admission;
  // A fallback after admission charges nothing; recording it gives the reservation back.
  if (!content) {
    await admission.session?.finish("failed");
    return { ...(await streamFallback(input, "index_unavailable", null)), reservation };
  }

  const provider = await deps.provider().catch(() => null);
  if (!provider) {
    await admission.session?.finish("failed");
    return { ...(await streamFallback(input, "model_unavailable", content)), reservation };
  }
  return runModelAnswer(input, provider, content, admission.session, reservation, deps);
}

async function runModelAnswer(
  input: AnswerInput,
  provider: Provider,
  content: DocsChatContent,
  session: DocsChatSession | null,
  reservation: DocsChatCapReservation,
  deps: DocsChatServiceDeps,
): Promise<AnswerRecord> {
  const deadline = AbortSignal.any([input.signal, AbortSignal.timeout(DOCS_CHAT_LIMITS.totalMs)]);
  let result: DocsChatResult;
  try {
    result = await runDocsChat({
      provider,
      content,
      site: input.site.site,
      messages: input.request.messages,
      signal: deadline,
      emit: input.emit,
      ...(session ? { onModelCost: async (call) => ({ stop: (await session.accrue(call)).stopped }) } : {}),
    });
  } catch (cause) {
    await session?.finish("failed");
    throw cause;
  }

  const billingOutcome = billingOutcomeOf(result);
  const charged = session ? (await session.finish(billingOutcome)).charged : 0;
  return {
    outcome: result.outcome,
    answer: result.answer,
    ...(result.scope ? { scope: result.scope } : {}),
    citations: result.citations,
    creditsCharged: charged,
    // The caps count the price of every answer, also when the meter charged
    // nothing (credits not enforced), so they bound the model cost in every case.
    creditsUsed: billingOutcome === "answered" ? deps.billing.pricePerAnswer : 0,
    modelCostUsd: result.modelCostUsd,
    reservation,
  };
}

/** Search results instead of a model answer. The search itself costs nothing. */
async function streamFallback(
  input: AnswerInput,
  reason: DocsChatFallbackReason,
  content: DocsChatContent | null,
): Promise<AnswerRecord> {
  const question = input.request.messages.at(-1)!.content;
  const hits: DocsChatSearchHit[] = content
    ? await content.search(question.slice(0, 200), DOCS_CHAT_LIMITS.prefetchResults, input.signal).catch(() => [])
    : [];
  const record = streamFixed(input.emit, fallbackText(input.site.site, reason, hits), "fallback");
  return { ...record, fallbackReason: reason };
}

function streamFixed(emit: AnswerInput["emit"], text: string, outcome: DocsChatUsageOutcome): AnswerRecord {
  const runId = crypto.randomUUID();
  emit({ type: "RUN_STARTED", runId });
  emitAnswerText(emit, crypto.randomUUID(), text);
  emit({ type: "RUN_FINISHED", runId, outcome });
  return { outcome, answer: text, citations: [], creditsCharged: 0, creditsUsed: 0, modelCostUsd: 0 };
}

/**
 * The waits before each new try of the usage write and the log write. Both
 * writes are idempotent by the answer id, so a new try is safe also when the
 * database committed the first try and only its reply was lost.
 */
export const RECORD_WRITE_RETRY_DELAYS_MS: readonly number[] = [100, 500];

/** The counters always; the log when it is on. A failure here never reaches the reader. */
async function recordAnswer(input: AnswerInput, record: AnswerRecord, latencyMs: number, deps: DocsChatServiceDeps): Promise<void> {
  await recordUsage(input, record, deps);
  await logQuestion(input, record, latencyMs, deps);
}

async function recordUsage(input: AnswerInput, record: AnswerRecord, deps: DocsChatServiceDeps): Promise<void> {
  const { live } = input.site;
  const usage: DocsChatUsageRecord = {
    answerId: input.answerId,
    day: record.reservation?.day ?? utcDay(deps.now()),
    siteId: live.siteId,
    projectId: live.projectId,
    outcome: record.outcome,
    creditsUsed: record.creditsUsed,
    reservedCredits: record.reservation?.credits ?? 0,
  };
  // Without this write, the day's counts miss the question, and a free answer
  // keeps its reservation against the caps. The error line has every field
  // of the record, so the counters can be put right by hand.
  await retried(() => deps.usage.recordAnswer(usage), RECORD_WRITE_RETRY_DELAYS_MS).catch((cause: unknown) =>
    console.error(JSON.stringify({ event: "docs_chat_usage_failed", ...usage, errorClass: errorName(cause) })),
  );
}

async function logQuestion(input: AnswerInput, record: AnswerRecord, latencyMs: number, deps: DocsChatServiceDeps): Promise<void> {
  const { log } = deps;
  if (!log) return;
  const { live } = input.site;
  const last = input.request.messages.at(-1)!;
  const visitorHash = await deps.visitorHash(live.siteId, input.context.clientKey).catch(() => "unkeyed");
  const entry: DocsChatLogEntry = {
    id: input.answerId,
    siteId: live.siteId,
    projectId: live.projectId,
    versionId: live.versionId,
    clientConversationId: input.request.conversationId ?? null,
    visitorHash,
    question: last.content,
    answer: record.answer,
    outcome: record.outcome,
    scope: record.scope ?? null,
    fallbackReason: record.fallbackReason ?? null,
    citations: record.citations,
    pageHref: last.role === "user" ? (last.pageContext?.href ?? null) : null,
    creditsCharged: record.creditsCharged,
    modelCostUsd: record.modelCostUsd,
    latencyMs,
  };
  await retried(() => log.log(entry), RECORD_WRITE_RETRY_DELAYS_MS).catch((cause: unknown) =>
    logRecordFailure("docs_chat_log_failed", live.siteId, cause),
  );
}

/** Runs `work`, and again after each delay while it fails. The last failure goes to the caller. */
async function retried<T>(work: () => Promise<T>, delaysMs: readonly number[]): Promise<T> {
  for (const delayMs of delaysMs) {
    try {
      return await work();
    } catch {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  return work();
}

function logRecordFailure(event: string, siteId: string, cause: unknown): void {
  console.warn(JSON.stringify({ event, siteId, errorClass: errorName(cause) }));
}

function errorName(cause: unknown): string {
  return cause instanceof Error ? cause.name : "UnknownError";
}

/** A refusal before the stream starts, as problem JSON. */
export function docsChatProblem(status: number, body: DocsChatProblem): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": DOCS_CHAT_PROBLEM_CONTENT_TYPE, "cache-control": "no-store" },
  });
}
