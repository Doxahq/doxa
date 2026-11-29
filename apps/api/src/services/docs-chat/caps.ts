import type { DocsChatFallbackReason } from "@doxahq/contracts/docs-chat";

export interface DocsChatCapInput {
  price: number;
  /** Credits the site already used today, reservations included. */
  siteToday: number;
  /** Model runs the site already started today. */
  siteRunsToday: number;
  /** The most model runs one site may start in one day. */
  dailyRunCap: number;
  /** Credits the project already used this month, reservations included. */
  projectMonth: number;
  /** Null: no daily cap. */
  dailyCap: number | null;
  monthlyCap: number;
}

export type DocsChatCapReason = Extract<DocsChatFallbackReason, "site_daily_cap" | "project_monthly_cap">;

/** Which cap one more answer would pass, or null when it fits under both. */
export function capReached(input: DocsChatCapInput): DocsChatCapReason | null {
  if (input.dailyCap !== null && input.siteToday + input.price > input.dailyCap) return "site_daily_cap";
  if (input.siteRunsToday + 1 > input.dailyRunCap) return "site_daily_cap";
  if (input.projectMonth + input.price > input.monthlyCap) return "project_monthly_cap";
  return null;
}
