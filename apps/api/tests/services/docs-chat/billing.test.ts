import { CreditsExhaustedError, DOXA_CATALOG, PlanLimitError, type DocsChatBilling } from "@doxahq/billing";
import { describe, expect, it, vi } from "vitest";

import type { DocsChatLiveSite, DocsChatReservation } from "../../../src/repositories/docs-chat";
import { capReached } from "../../../src/services/docs-chat/caps";
import {
  billingOutcomeOf,
  DEFAULT_DOCS_CHAT_MONTHLY_CREDIT_CAP,
  DOCS_CHAT_SITE_DAILY_MODEL_RUNS,
  DocsChatBillingGate,
  utcDay,
  utcMonthStart,
} from "../../../src/services/docs-chat/billing";

const LIVE: DocsChatLiveSite = {
  siteId: "s",
  projectId: "p",
  projectName: "Acme",
  versionId: "v",
  artifactPrefix: "sites/s/versions/v",
  chatIndexKey: "s_index",
};

function gate(options: {
  mode?: "off" | "shadow" | "on";
  siteToday?: number;
  siteRunsToday?: number;
  projectMonth?: number;
  monthlyCap?: number | null;
  begin?: DocsChatBilling["begin"];
} = {}) {
  const begin = vi.fn(options.begin ?? (async () => ({ accrue: async () => ({ stopped: false }), finish: async () => ({ charged: 5 }) })));
  const usage = {
    // The repository applies the same rule inside its transaction.
    reserveAnswerCredits: vi.fn(async (reservation: DocsChatReservation) =>
      capReached({
        price: reservation.price,
        siteToday: options.siteToday ?? 0,
        siteRunsToday: options.siteRunsToday ?? 0,
        projectMonth: options.projectMonth ?? 0,
        dailyCap: reservation.dailyCap,
        monthlyCap: reservation.monthlyCap,
        dailyRunCap: reservation.dailyRunCap,
      }) ?? ("reserved" as const),
    ),
    releaseAnswerCredits: vi.fn(async () => {}),
    monthlyCreditCap: vi.fn(async () => options.monthlyCap ?? null),
  };
  const instance = new DocsChatBillingGate({
    mode: options.mode ?? "on",
    catalog: DOXA_CATALOG,
    usage,
    port: () => ({ begin }),
    now: () => new Date("2026-11-28T23:59:00Z"),
  });
  return { instance, begin, usage };
}

describe("DocsChatBillingGate", () => {
  it("prices an answer at the catalog's flat 5 credits", () => {
    expect(gate().instance.pricePerAnswer).toBe(5);
  });

  it("opens the meter when every limit allows the answer", async () => {
    const { instance, begin, usage } = gate();
    const admission = await instance.admit(LIVE, "req");
    expect(admission).toMatchObject({ kind: "admitted", reservation: { day: "2026-11-28", credits: 5 } });
    expect(begin).toHaveBeenCalledWith("s", "req");
    expect(usage.reserveAnswerCredits).toHaveBeenCalledWith({
      day: "2026-11-28",
      monthStart: "2026-11-01",
      siteId: "s",
      projectId: "p",
      price: 5,
      dailyCap: 1_000,
      monthlyCap: DEFAULT_DOCS_CHAT_MONTHLY_CREDIT_CAP,
      dailyRunCap: DOCS_CHAT_SITE_DAILY_MODEL_RUNS,
    });
  });

  // COST GUARDRAIL (billing spec 10.9): one site cannot use more than its daily cap.
  it("stops at the site's daily cap, before the meter opens", async () => {
    const { instance, begin } = gate({ siteToday: 996 });
    expect(await instance.admit(LIVE, "req")).toEqual({ kind: "fallback", reason: "site_daily_cap" });
    expect(begin).not.toHaveBeenCalled();
  });

  it("allows the answer that reaches the daily cap exactly", async () => {
    expect((await gate({ siteToday: 995 }).instance.admit(LIVE, "req")).kind).toBe("admitted");
  });

  it("stops at the owner's monthly cap, else at the default cap", async () => {
    expect(await gate({ projectMonth: 98, monthlyCap: 100 }).instance.admit(LIVE, "req")).toEqual({
      kind: "fallback",
      reason: "project_monthly_cap",
    });
    expect(await gate({ projectMonth: DEFAULT_DOCS_CHAT_MONTHLY_CREDIT_CAP - 4 }).instance.admit(LIVE, "req")).toEqual({
      kind: "fallback",
      reason: "project_monthly_cap",
    });
  });

  it("treats a cap of 0 as chat paused", async () => {
    expect(await gate({ monthlyCap: 0 }).instance.admit(LIVE, "req")).toEqual({ kind: "fallback", reason: "project_monthly_cap" });
  });

  it("applies the caps but opens no meter when enforcement is not on", async () => {
    for (const mode of ["off", "shadow"] as const) {
      const { instance, begin } = gate({ mode });
      expect(await instance.admit(LIVE, "req")).toEqual({ kind: "admitted", session: null, reservation: { day: "2026-11-28", credits: 5 } });
      expect(begin).not.toHaveBeenCalled();
      expect(await gate({ mode, siteToday: 1_000 }).instance.admit(LIVE, "req")).toEqual({ kind: "fallback", reason: "site_daily_cap" });
    }
  });

  it("gives the reservation back when the plan or the credits refuse", async () => {
    const planLimit = new PlanLimitError({ key: "ai.docs_chat", limit: false, used: null, reason: "not_in_plan" });
    const { instance, usage } = gate({ begin: async () => Promise.reject(planLimit) });
    await instance.admit(LIVE, "req");
    expect(usage.releaseAnswerCredits).toHaveBeenCalledWith({ day: "2026-11-28", siteId: "s", credits: 5 });
  });

  it("turns a plan refusal and empty credits into fallbacks", async () => {
    const planLimit = new PlanLimitError({ key: "ai.docs_chat", limit: false, used: null, reason: "not_in_plan" });
    expect(await gate({ begin: async () => Promise.reject(planLimit) }).instance.admit(LIVE, "req")).toEqual({
      kind: "fallback",
      reason: "not_in_plan",
    });
    const exhausted = new CreditsExhaustedError({ accountId: "a", needed: 5, available: 0, reason: "payg_off", resetsAt: null });
    expect(await gate({ begin: async () => Promise.reject(exhausted) }).instance.admit(LIVE, "req")).toEqual({
      kind: "fallback",
      reason: "credits_exhausted",
    });
  });

  it("lets other errors through", async () => {
    await expect(gate({ begin: async () => Promise.reject(new Error("db down")) }).instance.admit(LIVE, "req")).rejects.toThrow("db down");
  });
});

describe("billing helpers", () => {
  it("charges only a model answer that the docs fully support", () => {
    expect(billingOutcomeOf({ outcome: "answered", ruleReply: false, scope: "supported" })).toBe("answered");
    expect(billingOutcomeOf({ outcome: "answered", ruleReply: true })).toBe("no_answer");
    expect(billingOutcomeOf({ outcome: "no_answer", ruleReply: false, scope: "unsupported" })).toBe("no_answer");
    expect(billingOutcomeOf({ outcome: "failed", ruleReply: false })).toBe("failed");
  });

  it("makes a partial answer, or a model answer without a scope, the free partial outcome", () => {
    expect(billingOutcomeOf({ outcome: "answered", ruleReply: false, scope: "partial" })).toBe("partial");
    expect(billingOutcomeOf({ outcome: "answered", ruleReply: false })).toBe("partial");
  });

  it("uses UTC days and months", () => {
    expect(utcDay(new Date("2026-12-01T00:30:00+02:00"))).toBe("2026-11-30");
    expect(utcMonthStart(new Date("2026-11-30T23:00:00Z"))).toBe("2026-11-01");
  });
});

describe("capReached", () => {
  const base = { price: 5, siteToday: 0, siteRunsToday: 0, projectMonth: 0, dailyCap: 1_000, monthlyCap: 2_000, dailyRunCap: 1_000 };

  it("allows the answer that reaches a cap exactly, and refuses the next", () => {
    expect(capReached({ ...base, siteToday: 995 })).toBeNull();
    expect(capReached({ ...base, siteToday: 996 })).toBe("site_daily_cap");
    expect(capReached({ ...base, projectMonth: 1_995 })).toBeNull();
    expect(capReached({ ...base, projectMonth: 1_996 })).toBe("project_monthly_cap");
  });

  // COST GUARDRAIL: unanswered questions cost the owner nothing, but they run the model.
  it("stops a site at its daily model runs, answered or not", () => {
    expect(capReached({ ...base, siteRunsToday: 999 })).toBeNull();
    expect(capReached({ ...base, siteRunsToday: 1_000 })).toBe("site_daily_cap");
  });

  it("checks the daily cap first, and has no daily cap when it is null", () => {
    expect(capReached({ ...base, siteToday: 1_000, projectMonth: 2_000 })).toBe("site_daily_cap");
    expect(capReached({ ...base, dailyCap: null, siteToday: 50_000 })).toBeNull();
  });
});
