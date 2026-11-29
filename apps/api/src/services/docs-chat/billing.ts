import {
  CreditsExhaustedError,
  DOCS_CHAT_ACTION,
  PlanLimitError,
  type BillingEnforcement,
  type Catalog,
  type DocsChatBilling,
  type DocsChatOutcome,
  type DocsChatSession,
} from "@doxahq/billing";
import type { DocsChatFallbackReason } from "@doxahq/contracts/docs-chat";
import type { DocsChatResult } from "@doxahq/docs-chat";

import type { DocsChatLiveSite, DocsChatRepository } from "../../repositories/docs-chat";

/** The monthly chat cap of a project that never set one. */
export const DEFAULT_DOCS_CHAT_MONTHLY_CREDIT_CAP = 2_000;

/**
 * Model runs one site may start in one UTC day, answered or not. Unanswered
 * questions cost the owner nothing, so the credit caps alone do not bound the
 * model cost: this does (at most about $0.05 a run).
 */
export const DOCS_CHAT_SITE_DAILY_MODEL_RUNS = 1_000;

export type DocsChatAdmission =
  /**
   * `session` is null when credits are not enforced: the answer runs
   * unmetered. `reservation` is what the caps already count for this answer.
   */
  | { kind: "admitted"; session: DocsChatSession | null; reservation: DocsChatCapReservation }
  | { kind: "fallback"; reason: DocsChatFallbackReason };

/** The credits reserved against the caps for one answer, on one UTC day. */
export interface DocsChatCapReservation {
  day: string;
  credits: number;
}

export interface DocsChatBillingGateDeps {
  mode: BillingEnforcement;
  catalog: Catalog;
  usage: Pick<DocsChatRepository, "reserveAnswerCredits" | "releaseAnswerCredits" | "monthlyCreditCap">;
  /** The billing port for one site (`createDocsChatBilling`). Built only in `on` mode. */
  port: (live: DocsChatLiveSite) => DocsChatBilling;
  now: () => Date;
}

/**
 * Decides whether one question may run the model, and opens its meter.
 *
 * Visitors start chat requests, but the site owner pays (billing spec 10.9).
 * So every question passes three limits before any model call:
 * 1. the site's daily cap (`perSiteDailyCapCredits`), against a bot on one site;
 * 2. the project's monthly chat cap, which the owner sets, so chat cannot use
 *    the credits that generations need;
 * 3. the plan and the credits, through the meter (only when enforcement is on).
 * The caps reserve the answer's price atomically, so questions that arrive
 * together cannot pass them, and they count the price in every mode.
 */
export class DocsChatBillingGate {
  constructor(private readonly deps: DocsChatBillingGateDeps) {}

  /** The price of one answer, in credits. */
  get pricePerAnswer(): number {
    const pricing = this.deps.catalog.actions[DOCS_CHAT_ACTION].pricing;
    return pricing.kind === "flat" ? pricing.credits : 0;
  }

  async admit(live: DocsChatLiveSite, requestId: string): Promise<DocsChatAdmission> {
    const now = this.deps.now();
    const reservation: DocsChatCapReservation = { day: utcDay(now), credits: this.pricePerAnswer };
    const monthlyCap = (await this.deps.usage.monthlyCreditCap(live.projectId)) ?? DEFAULT_DOCS_CHAT_MONTHLY_CREDIT_CAP;
    const reserved = await this.deps.usage.reserveAnswerCredits({
      day: reservation.day,
      monthStart: utcMonthStart(now),
      siteId: live.siteId,
      projectId: live.projectId,
      price: reservation.credits,
      dailyCap: this.deps.catalog.actions[DOCS_CHAT_ACTION].perSiteDailyCapCredits ?? null,
      monthlyCap,
      dailyRunCap: DOCS_CHAT_SITE_DAILY_MODEL_RUNS,
    });
    if (reserved !== "reserved") return { kind: "fallback", reason: reserved };
    if (this.deps.mode !== "on") return { kind: "admitted", session: null, reservation };

    try {
      const session = await this.deps.port(live).begin(live.siteId, requestId);
      return { kind: "admitted", session, reservation };
    } catch (cause) {
      await this.deps.usage.releaseAnswerCredits({ day: reservation.day, siteId: live.siteId, credits: reservation.credits });
      if (cause instanceof PlanLimitError) return { kind: "fallback", reason: "not_in_plan" };
      if (cause instanceof CreditsExhaustedError) return { kind: "fallback", reason: "credits_exhausted" };
      throw cause;
    }
  }
}

/**
 * The billing outcome of an answer. Only a model answer that the docs fully
 * support is charged. A model answer without the `supported` scope is
 * `partial`, so an answer is never charged by mistake.
 */
export function billingOutcomeOf(result: Pick<DocsChatResult, "outcome" | "ruleReply" | "scope">): DocsChatOutcome {
  if (result.outcome === "failed") return "failed";
  if (result.outcome === "no_answer" || result.ruleReply) return "no_answer";
  return result.scope === "supported" ? "answered" : "partial";
}

/** `YYYY-MM-DD` in UTC. */
export function utcDay(at: Date): string {
  return at.toISOString().slice(0, 10);
}

/** The first day of the UTC month, `YYYY-MM-01`. */
export function utcMonthStart(at: Date): string {
  return `${at.toISOString().slice(0, 7)}-01`;
}
