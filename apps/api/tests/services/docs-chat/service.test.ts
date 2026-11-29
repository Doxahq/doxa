import type { DocsChatSession } from "@doxahq/billing";
import type { DocsChatStreamEvent } from "@doxahq/contracts/docs-chat";
import { scriptedProvider, type ScriptedTurn } from "@doxahq/docs-chat/testing";
import type { RuntimeSearchResult } from "@doxahq/docs-search/contracts";
import type { SearchReader } from "@doxahq/docs-search/providers";
import { describe, expect, it, vi } from "vitest";

import type { DocsChatLogEntry } from "../../../src/repositories/docs-chat-log";
import type { DocsChatUsageRecord } from "../../../src/repositories/docs-chat";
import type { DocsChatAdmission } from "../../../src/services/docs-chat/billing";
import { answerDocsChat, RECORD_WRITE_RETRY_DELAYS_MS, type DocsChatServiceDeps } from "../../../src/services/docs-chat/service";
import type { DocsChatSiteContext } from "../../../src/services/docs-chat/site-context";

const SITE_ID = "11111111-1111-4111-8111-111111111111";
const VERSION_ID = "22222222-2222-4222-8222-222222222222";
const CONTEXT = { siteId: SITE_ID, versionId: VERSION_ID, hostname: "acme.doxa.page", clientKey: "1.2.3.4" };
const QUESTION = { messages: [{ role: "user", content: "What Node version do I need?" }] };
const RESERVATION = { day: "2026-11-28", credits: 5 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const INSTALL_RESULT: RuntimeSearchResult = {
  id: "/guides/install",
  slug: "/guides/install",
  title: "Install",
  breadcrumb: ["Guides"],
  snippetLine: "Node 24 or later.",
  snippetAnchor: "requirements",
  score: 9,
  terms: ["node"],
};

function siteContext(overrides: Partial<DocsChatSiteContext["site"]> = {}, chatIndexKey: string | null = "s_index"): DocsChatSiteContext {
  return {
    live: { siteId: SITE_ID, projectId: "p", projectName: "Acme", versionId: VERSION_ID, artifactPrefix: "sites/s/versions/v", chatIndexKey },
    chatOn: true,
    site: { name: "Acme", pages: [{ href: "/guides/install", title: "Install" }], ...overrides },
    pages: new Map([["/guides/install", { title: "Install", sourcePath: "source/guides/install/index.mdx" }]]),
  };
}

function fakeSession(charged = 5) {
  const accrue = vi.fn(async () => ({ stopped: false }));
  const finish = vi.fn(async (outcome: string) => ({ charged: outcome === "answered" ? charged : 0 }));
  const session: DocsChatSession = { accrue, finish };
  return { session, accrue, finish };
}

function setup(options: {
  site?: DocsChatSiteContext | null;
  turns?: ScriptedTurn[];
  admission?: DocsChatAdmission;
  provider?: "none";
  searchReader?: SearchReader | null;
  logging?: boolean;
} = {}) {
  const search = vi.fn<SearchReader["search"]>(async () => [INSTALL_RESULT]);
  const admit = vi.fn(async (): Promise<DocsChatAdmission> => options.admission ?? { kind: "admitted", session: null, reservation: RESERVATION });
  const recordAnswer = vi.fn(async (_record: DocsChatUsageRecord) => {});
  const log = vi.fn(async (_entry: DocsChatLogEntry) => {});
  const work: Promise<unknown>[] = [];
  const deps: DocsChatServiceDeps = {
    sites: { load: async () => (options.site === undefined ? siteContext() : options.site) },
    searchReader: options.searchReader === undefined ? { search } : options.searchReader,
    store: { read: async () => "---\ntitle: Install\n---\n\n## Requirements\n\nNode 24 or later.\n" },
    billing: { admit, pricePerAnswer: 5 },
    usage: { recordAnswer },
    log: options.logging === false ? null : { log },
    provider: async () => (options.provider === "none" ? null : scriptedProvider(options.turns ?? [])),
    visitorHash: async () => "visitor-hash",
    now: () => new Date("2026-11-28T12:00:00Z"),
    waitUntil: (promise) => work.push(promise),
  };
  return { deps, search, admit, recordAnswer, log, settled: () => Promise.all(work) };
}

async function ask(deps: DocsChatServiceDeps, body: unknown = QUESTION, context: unknown = CONTEXT) {
  const response = await answerDocsChat({ context, body, signal: new AbortController().signal }, deps);
  return response;
}

async function readEvents(response: Response): Promise<DocsChatStreamEvent[]> {
  const text = await response.text();
  return text
    .split("\n\n")
    .filter((chunk) => chunk.startsWith("data: "))
    .map((chunk) => JSON.parse(chunk.slice(6)) as DocsChatStreamEvent);
}

function answerText(events: DocsChatStreamEvent[]): string {
  return events.flatMap((event) => (event.type === "TEXT_MESSAGE_CONTENT" ? [event.delta] : [])).join("");
}

const SUBMIT = {
  calls: [
    {
      name: "submit_answer",
      args: { scope: "supported", answer: "Use Node 24 or later.", citations: [{ title: "Install", href: "/guides/install#requirements" }] },
    },
  ],
};

describe("answerDocsChat refusals", () => {
  it("refuses a context that is not the dispatcher's", async () => {
    const { deps } = setup();
    const response = await ask(deps, QUESTION, { siteId: "not-a-uuid" });
    expect(response.status).toBe(400);
  });

  it("refuses a question above the limit and a last message that is not a question", async () => {
    const { deps } = setup();
    expect((await ask(deps, { messages: [{ role: "user", content: "x".repeat(2_001) }] })).status).toBe(400);
    expect((await ask(deps, { messages: [{ role: "assistant", content: "hi" }] })).status).toBe(400);
  });

  // SECURITY: the body cannot pick the site; extra fields are ignored.
  it("ignores a site id in the body", async () => {
    const load = vi.fn(async () => siteContext());
    const { deps } = setup({ turns: [SUBMIT] });
    await ask({ ...deps, sites: { load } }, { ...QUESTION, siteId: "33333333-3333-4333-8333-333333333333" });
    expect(load).toHaveBeenCalledWith(SITE_ID);
  });

  it("answers 403 when the site turned chat off", async () => {
    const { deps } = setup({ site: { ...siteContext(), chatOn: false } });
    const response = await ask(deps);
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ code: "chat_off" });
  });
});

describe("answerDocsChat answers", () => {
  it("streams a model answer, charges it once and records it", async () => {
    const { session, finish } = fakeSession();
    const { deps, recordAnswer, log, settled } = setup({ turns: [SUBMIT], admission: { kind: "admitted", session, reservation: RESERVATION } });

    const response = await ask(deps);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const events = await readEvents(response);
    await settled();

    expect(answerText(events)).toContain("Use Node 24 or later.");
    expect(finish).toHaveBeenCalledWith("answered");
    expect(recordAnswer).toHaveBeenCalledWith({
      answerId: expect.stringMatching(UUID),
      day: "2026-11-28",
      siteId: SITE_ID,
      projectId: "p",
      outcome: "answered",
      creditsUsed: 5,
      reservedCredits: 5,
    });
    expect(log.mock.calls[0]![0]).toMatchObject({
      question: "What Node version do I need?",
      outcome: "answered",
      scope: "supported",
      creditsCharged: 5,
      visitorHash: "visitor-hash",
      citations: [{ title: "Install", href: "/guides/install#requirements" }],
    });
  });

  // The id makes the usage write and the log write safe to try again.
  it("gives billing, the usage counters and the log one answer id", async () => {
    const { deps, admit, recordAnswer, log, settled } = setup({ turns: [SUBMIT] });
    await readEvents(await ask(deps));
    await settled();

    const answerId = recordAnswer.mock.calls[0]![0].answerId;
    expect(answerId).toMatch(UUID);
    expect(admit).toHaveBeenCalledWith(expect.objectContaining({ siteId: SITE_ID }), answerId);
    expect(log.mock.calls[0]![0].id).toBe(answerId);
  });

  it("gives each question its own answer id", async () => {
    const { deps, recordAnswer, settled } = setup({ turns: [SUBMIT] });
    await readEvents(await ask(deps));
    await readEvents(await ask(deps));
    await settled();

    const [first, second] = recordAnswer.mock.calls.map(([record]) => record.answerId);
    expect(first).not.toBe(second);
  });

  it("searches the site's own chat index with the chat profile", async () => {
    const { deps, search, settled } = setup({ turns: [SUBMIT] });
    await readEvents(await ask(deps));
    await settled();
    expect(search).toHaveBeenCalledWith(expect.objectContaining({ indexKey: "s_index", profile: "chat" }));
  });

  it("shows a partial answer but charges nothing for it, and gives the reservation back", async () => {
    const { session, finish } = fakeSession();
    const partial = {
      calls: [
        {
          name: "submit_answer",
          args: {
            scope: "partial",
            answer: "Use Node 24 or later.",
            unsupportedReason: "Deno support",
            citations: [{ title: "Install", href: "/guides/install#requirements" }],
          },
        },
      ],
    };
    const { deps, recordAnswer, log, settled } = setup({ turns: [partial], admission: { kind: "admitted", session, reservation: RESERVATION } });
    const events = await readEvents(await ask(deps));
    await settled();

    expect(answerText(events)).toContain("Not covered in the docs: Deno support");
    expect(finish).toHaveBeenCalledWith("partial");
    expect(recordAnswer).toHaveBeenCalledWith(expect.objectContaining({ outcome: "answered", creditsUsed: 0, reservedCredits: 5 }));
    expect(log.mock.calls[0]![0]).toMatchObject({ outcome: "answered", scope: "partial", creditsCharged: 0 });
  });

  it("writes the usage again with the same answer id when a write fails once", async () => {
    const { deps, recordAnswer, settled } = setup({ turns: [SUBMIT] });
    recordAnswer.mockRejectedValueOnce(new Error("connection reset"));
    await readEvents(await ask(deps));
    await settled();
    expect(recordAnswer).toHaveBeenCalledTimes(2);
    expect(recordAnswer.mock.calls[1]![0]).toEqual(recordAnswer.mock.calls[0]![0]);
  });

  it("writes the log again with the same message id when a write fails once", async () => {
    const { deps, log, settled } = setup({ turns: [SUBMIT] });
    log.mockRejectedValueOnce(new Error("connection reset"));
    await readEvents(await ask(deps));
    await settled();
    expect(log).toHaveBeenCalledTimes(2);
    expect(log.mock.calls[1]![0]).toEqual(log.mock.calls[0]![0]);
  });

  it("warns once when the log write keeps failing", async () => {
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { deps, log, settled } = setup({ turns: [SUBMIT] });
      log.mockRejectedValue(new Error("database down"));
      const events = await readEvents(await ask(deps));
      await settled();

      expect(log).toHaveBeenCalledTimes(RECORD_WRITE_RETRY_DELAYS_MS.length + 1);
      expect(answerText(events)).toContain("Use Node 24 or later.");
      const lines = warnings.mock.calls.map(([message]) => String(message)).filter((message) => message.includes("docs_chat_log_failed"));
      expect(lines.map((line) => JSON.parse(line))).toEqual([{ event: "docs_chat_log_failed", siteId: SITE_ID, errorClass: "Error" }]);
    } finally {
      warnings.mockRestore();
    }
  });

  it("logs every number of the usage record when the write keeps failing", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { deps, recordAnswer, settled } = setup({ turns: [SUBMIT] });
      recordAnswer.mockRejectedValue(new Error("database down"));
      const events = await readEvents(await ask(deps));
      await settled();

      expect(recordAnswer).toHaveBeenCalledTimes(RECORD_WRITE_RETRY_DELAYS_MS.length + 1);
      // The reader still got the answer.
      expect(answerText(events)).toContain("Use Node 24 or later.");
      const line = errors.mock.calls.map(([message]) => String(message)).find((message) => message.includes("docs_chat_usage_failed"));
      expect(JSON.parse(line!)).toEqual({
        event: "docs_chat_usage_failed",
        answerId: expect.stringMatching(UUID),
        day: "2026-11-28",
        siteId: SITE_ID,
        projectId: "p",
        outcome: "answered",
        creditsUsed: 5,
        reservedCredits: 5,
        errorClass: "Error",
      });
    } finally {
      errors.mockRestore();
    }
  });

  it("charges nothing when the docs do not answer", async () => {
    const { session, finish } = fakeSession();
    const { deps, recordAnswer, settled } = setup({ turns: [{ text: "no idea" }], admission: { kind: "admitted", session, reservation: RESERVATION } });
    await readEvents(await ask(deps));
    await settled();
    expect(finish).toHaveBeenCalledWith("no_answer");
    // The reservation goes back: 0 used, 5 reserved.
    expect(recordAnswer).toHaveBeenCalledWith(expect.objectContaining({ outcome: "no_answer", creditsUsed: 0, reservedCredits: 5 }));
  });

  it("counts the price toward the caps when credits are not enforced", async () => {
    const { deps, recordAnswer, log, settled } = setup({ turns: [SUBMIT] });
    await readEvents(await ask(deps));
    await settled();
    expect(recordAnswer).toHaveBeenCalledWith(expect.objectContaining({ creditsUsed: 5 }));
    expect(log.mock.calls[0]![0]).toMatchObject({ creditsCharged: 0 });
  });

  // COST GUARDRAIL: an account whose credits are not enforced still fills the caps.
  it("counts the price toward the caps when the meter charged nothing", async () => {
    const { session } = fakeSession(0);
    const { deps, recordAnswer, settled } = setup({ turns: [SUBMIT], admission: { kind: "admitted", session, reservation: RESERVATION } });
    await readEvents(await ask(deps));
    await settled();
    expect(recordAnswer).toHaveBeenCalledWith(expect.objectContaining({ outcome: "answered", creditsUsed: 5 }));
  });

  it("sends one end event when recording fails after the answer", async () => {
    const { deps, settled } = setup({ turns: [SUBMIT] });
    const events = await readEvents(await ask({ ...deps, visitorHash: async () => Promise.reject(new Error("no key")) }));
    await settled();
    expect(events.filter((event) => event.type === "RUN_FINISHED" || event.type === "RUN_ERROR")).toHaveLength(1);
  });

  it("answers an owner reply rule without billing or a model", async () => {
    const { deps, admit, recordAnswer, settled } = setup({
      site: siteContext({ rules: [{ triggers: ["node version"], action: "reply", text: "See [Requirements](/guides/install#requirements)." }] }),
    });
    const events = await readEvents(await ask(deps));
    await settled();
    expect(answerText(events)).toBe("See [Requirements](/guides/install#requirements).");
    expect(admit).not.toHaveBeenCalled();
    expect(recordAnswer).toHaveBeenCalledWith(expect.objectContaining({ outcome: "answered", creditsUsed: 0, reservedCredits: 0 }));
  });

  it("does not store questions when logging is off", async () => {
    const { deps, recordAnswer, log, settled } = setup({ turns: [SUBMIT], logging: false });
    await readEvents(await ask(deps));
    await settled();
    expect(log).not.toHaveBeenCalled();
    expect(recordAnswer).toHaveBeenCalled();
  });
});

describe("answerDocsChat fallbacks", () => {
  it("lists search results without a model call when a cap is reached", async () => {
    const { deps, recordAnswer, log, settled } = setup({ admission: { kind: "fallback", reason: "project_monthly_cap" } });
    const events = await readEvents(await ask(deps));
    await settled();

    const text = answerText(events);
    // One text for every billing state: a reader cannot tell which limit fired.
    expect(text).toContain("AI answers are not available on this site right now.");
    expect(text).toContain("[Install](/guides/install#requirements)");
    expect(events.at(-1)).toMatchObject({ type: "RUN_FINISHED", outcome: "fallback" });
    expect(recordAnswer).toHaveBeenCalledWith(expect.objectContaining({ outcome: "fallback", creditsUsed: 0 }));
    expect(log.mock.calls[0]![0]).toMatchObject({ fallbackReason: "project_monthly_cap" });
  });

  it("falls back without searching, and releases the meter, when the site has no chat index yet", async () => {
    const { session, finish } = fakeSession();
    const { deps, search, settled } = setup({ site: siteContext({}, null), admission: { kind: "admitted", session, reservation: RESERVATION } });
    const events = await readEvents(await ask(deps));
    await settled();
    expect(answerText(events)).toContain("The assistant is updating its copy of the docs.");
    expect(search).not.toHaveBeenCalled();
    expect(finish).toHaveBeenCalledWith("failed");
  });

  // A Free site never gets a chat index: its readers hear "not available", not "updating".
  it("tells a site without chat in its plan before it looks for an index", async () => {
    const { deps, settled } = setup({ site: siteContext({}, null), admission: { kind: "fallback", reason: "not_in_plan" } });
    const events = await readEvents(await ask(deps));
    await settled();
    expect(answerText(events)).toContain("AI answers are not available on this site right now.");
  });

  it("falls back when this deployment has no search key", async () => {
    const { deps, settled } = setup({ searchReader: null });
    const events = await readEvents(await ask(deps));
    await settled();
    expect(answerText(events)).toContain("The assistant is updating its copy of the docs.");
  });

  it("releases the meter and falls back when no model is reachable", async () => {
    const { session, finish } = fakeSession();
    const { deps, settled } = setup({ provider: "none", admission: { kind: "admitted", session, reservation: RESERVATION } });
    const events = await readEvents(await ask(deps));
    await settled();
    expect(finish).toHaveBeenCalledWith("failed");
    expect(answerText(events)).toContain("The assistant is not available right now.");
  });

  it("never names the owner's credits to a reader", async () => {
    const { deps, settled } = setup({ admission: { kind: "fallback", reason: "credits_exhausted" } });
    const events = await readEvents(await ask(deps));
    await settled();
    expect(answerText(events)).not.toMatch(/credit/i);
  });
});
