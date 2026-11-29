import { describe, expect, it } from "vitest";

import { DOXA_CATALOG, PlanLimitError, createDocsChatBilling, defineCatalog, type Catalog, type DocsChatOutcome } from "../src/index";
import { createTestBilling, type TestBilling } from "../src/testing";
import { accountWithCredits } from "./helpers/fixtures";

/** A metered chat price, to check that the port charges usage too (spec 10.9). */
const meteredChat: Catalog = defineCatalog({
  ...DOXA_CATALOG,
  actions: {
    ...DOXA_CATALOG.actions,
    "docs_chat.answer": {
      status: "live",
      feature: "ai.docs_chat",
      pricing: {
        kind: "metered",
        base: 2,
        minCap: 10,
        defaultCap: 50,
        maxCap: 100,
        inFlightMarginCredits: 10,
        defaultEstimateCredits: 10,
        charge: { answered: "base+usage", partial: "none", no_answer: "none", failed: "none" },
      },
      perSiteDailyCapCredits: 1_000,
    },
  },
});

/** The catalog before chat went live, to keep the `coming_soon` path covered. */
const plannedChat: Catalog = defineCatalog({
  ...DOXA_CATALOG,
  actions: {
    ...DOXA_CATALOG.actions,
    "docs_chat.answer": {
      status: "planned",
      feature: "ai.docs_chat",
      pricing: { kind: "unset", charge: { answered: "base+usage", partial: "none", no_answer: "none", failed: "none" } },
      perSiteDailyCapCredits: null,
    },
  },
});

/** A fake chat flow: one model call, then an outcome. */
async function chat(billing: TestBilling, requestId: string, outcome: DocsChatOutcome) {
  const account = await accountWithCredits(billing, 1_000);
  await billing.store.insertOverride(
    { accountId: account.id, key: "plan", value: "pro", reason: "test", startsAt: null, expiresAt: null, createdBy: "test" },
    billing.clock.now(),
  );
  const port = createDocsChatBilling({
    catalog: billing.catalog,
    meter: billing.meter,
    resolveSite: async () => ({ accountId: account.id, entitlements: (await billing.entitlements.forAccount(account.id)).entitlements }),
  });
  const session = await port.begin("site_1", requestId);
  await session.accrue({ callId: `${requestId}:1`, costUsd: 0.01 });
  return session.finish(outcome);
}

describe("docs chat billing port", () => {
  it("is coming_soon while the action is planned", async () => {
    const billing = createTestBilling({ catalog: plannedChat });
    const error = await chat(billing, "q0", "answered").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(PlanLimitError);
    expect(error).toMatchObject({ code: "plan_limit", details: { key: "ai.docs_chat", reason: "coming_soon" } });
  });

  it("charges a metered answer: base + usage", async () => {
    expect(await chat(createTestBilling({ catalog: meteredChat }), "q1", "answered")).toEqual({ charged: 2 + 3 });
  });

  it("charges the live catalog's flat 5 credits for an answer, whatever the model cost", async () => {
    expect(await chat(createTestBilling(), "q4", "answered")).toEqual({ charged: 5 });
  });

  it("charges nothing for a partial answer, also when the price is metered", async () => {
    expect(await chat(createTestBilling(), "q6", "partial")).toEqual({ charged: 0 });
    expect(await chat(createTestBilling({ catalog: meteredChat }), "q7", "partial")).toEqual({ charged: 0 });
  });

  it("charges nothing for no answer or an error", async () => {
    expect(await chat(createTestBilling(), "q2", "no_answer")).toEqual({ charged: 0 });
    expect(await chat(createTestBilling(), "q3", "failed")).toEqual({ charged: 0 });
  });

  it("denies chat on the Free plan", async () => {
    const billing = createTestBilling();
    const account = await accountWithCredits(billing, 1_000);
    const port = createDocsChatBilling({
      catalog: billing.catalog,
      meter: billing.meter,
      resolveSite: async () => ({ accountId: account.id, entitlements: (await billing.entitlements.forAccount(account.id)).entitlements }),
    });
    await expect(port.begin("site_1", "q5")).rejects.toMatchObject({ details: { key: "ai.docs_chat", reason: "not_in_plan" } });
  });
});
