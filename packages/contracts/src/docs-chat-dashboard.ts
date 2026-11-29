import { z } from "zod";

/**
 * The dashboard side of the docs chat: the project's AI assistant page and the money
 * setting. The settings that change answers live in site config
 * (`features.ai`), not here.
 */

/** The highest monthly chat cap a project can set, in credits. */
export const DOCS_CHAT_MONTHLY_CAP_MAX = 1_000_000;

export const updateDocsChatSettingsInputSchema = z
  .object({
    monthlyCreditCap: z
      .number()
      .int("Use a whole number of credits.")
      .min(0, "Use 0 or more credits.")
      .max(DOCS_CHAT_MONTHLY_CAP_MAX, `Use at most ${DOCS_CHAT_MONTHLY_CAP_MAX.toLocaleString("en-US")} credits.`),
  })
  .strict();

export type UpdateDocsChatSettingsInput = z.infer<typeof updateDocsChatSettingsInputSchema>;

export const DOCS_CHAT_QUESTION_OUTCOMES = ["answered", "no_answer", "fallback", "failed"] as const;
export type DocsChatQuestionOutcome = (typeof DOCS_CHAT_QUESTION_OUTCOMES)[number];

export interface DocsChatUsageTotals {
  questions: number;
  answered: number;
  noAnswer: number;
  fallback: number;
  failed: number;
  creditsUsed: number;
}

export interface DocsChatUsageDayView extends DocsChatUsageTotals {
  /** `YYYY-MM-DD`, UTC. */
  day: string;
}

export interface DocsChatOverview {
  /** False while the platform keeps chat off: questions get no AI answer. */
  available: boolean;
  /** True when the platform stores questions for this page. */
  questionsLogged: boolean;
  pricePerAnswer: number;
  monthlyCreditCap: number;
  defaultMonthlyCreditCap: number;
  /** Credits one site may use per day, against bots. */
  siteDailyCapCredits: number | null;
  /** True when the viewer may change the cap (`billing.manage`). */
  canManageCap: boolean;
  /** This calendar month, UTC. */
  month: DocsChatUsageTotals;
  /** The last 30 days, newest first. Days without questions are absent. */
  days: DocsChatUsageDayView[];
}

export interface DocsChatQuestionView {
  id: string;
  question: string;
  answer: string | null;
  outcome: DocsChatQuestionOutcome;
  scope: string | null;
  fallbackReason: string | null;
  citations: { title: string; href: string }[];
  pageHref: string | null;
  creditsCharged: number;
  feedback: number | null;
  createdAt: string;
}

export interface DocsChatQuestionsResponse {
  questionsLogged: boolean;
  items: DocsChatQuestionView[];
  /** The id of the last question. Pass it as `before` for the next page. Null on the last page. */
  nextBefore: string | null;
}

export interface DocsChatGapView {
  question: string;
  count: number;
  lastAskedAt: string;
}

export interface DocsChatGapsResponse {
  questionsLogged: boolean;
  items: DocsChatGapView[];
}

export const docsChatQuestionsQuerySchema = z.object({
  outcome: z.enum(DOCS_CHAT_QUESTION_OUTCOMES).optional(),
  /** The `nextBefore` of the previous page: the id of its last question. */
  before: z.uuid().optional(),
});
