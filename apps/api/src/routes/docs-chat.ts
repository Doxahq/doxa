import { DOCS_CHAT_ACTION, DOXA_CATALOG } from "@doxahq/billing";
import {
  docsChatQuestionsQuerySchema,
  updateDocsChatSettingsInputSchema,
  type DocsChatGapsResponse,
  type DocsChatOverview,
  type DocsChatQuestionsResponse,
  type DocsChatUsageTotals,
} from "@doxahq/contracts/docs-chat-dashboard";

import type { Env } from "../env";
import { createApiRouter, type ApiApp } from "../http/app";
import { withProjectAccess } from "../http/project-access";
import { error, json } from "../http/response";
import { parseValidatedJson } from "../http/validation";
import { DocsChatRepository, type DocsChatUsageDay } from "../repositories/docs-chat";
import { DocsChatLogRepository } from "../repositories/docs-chat-log";
import { DEFAULT_DOCS_CHAT_MONTHLY_CREDIT_CAP, utcDay, utcMonthStart } from "../services/docs-chat/billing";

const QUESTIONS_PAGE_SIZE = 50;
const GAPS_LIMIT = 50;
const USAGE_DAYS = 30;
const GAP_WINDOW_DAYS = 30;
const DAY_MS = 86_400_000;

/**
 * The project's AI assistant page: usage, the monthly cap, the logged questions and
 * the questions the docs did not answer (content gaps).
 */
export function createDocsChatRoutes(): ApiApp {
  const app = createApiRouter();

  app.get("/", (context) =>
    withProjectAccess(context, "project.read", async (access) => {
      const repository = new DocsChatRepository(context.env);
      const now = new Date();
      const [cap, days, monthDays] = await Promise.all([
        repository.monthlyCreditCap(access.projectId),
        repository.listProjectUsage(access.projectId, utcDay(new Date(now.getTime() - (USAGE_DAYS - 1) * DAY_MS))),
        repository.listProjectUsage(access.projectId, utcMonthStart(now)),
      ]);
      const pricing = DOXA_CATALOG.actions[DOCS_CHAT_ACTION];
      const overview: DocsChatOverview = {
        available: context.env.DOCS_CHAT_ENABLED === "true",
        questionsLogged: questionsLogged(context.env),
        pricePerAnswer: pricing.pricing.kind === "flat" ? pricing.pricing.credits : 0,
        monthlyCreditCap: cap ?? DEFAULT_DOCS_CHAT_MONTHLY_CREDIT_CAP,
        defaultMonthlyCreditCap: DEFAULT_DOCS_CHAT_MONTHLY_CREDIT_CAP,
        siteDailyCapCredits: pricing.perSiteDailyCapCredits ?? null,
        canManageCap: access.capabilities.has("billing.manage"),
        month: sumUsage(monthDays),
        days,
      };
      return json(overview);
    }),
  );

  // The cap limits what chat may spend, so only people who manage billing set it.
  app.put("/settings", (context) =>
    withProjectAccess(context, "billing.manage", async (access) => {
      const input = await parseValidatedJson(context, updateDocsChatSettingsInputSchema, "Invalid chat settings.");
      if (!input.ok) return input.response;
      await new DocsChatRepository(context.env).saveMonthlyCreditCap(access.projectId, input.data.monthlyCreditCap, access.actorUserId);
      return json({ monthlyCreditCap: input.data.monthlyCreditCap });
    }),
  );

  app.get("/questions", (context) =>
    withProjectAccess(context, "project.read", async (access) => {
      const query = docsChatQuestionsQuerySchema.safeParse(context.req.query());
      if (!query.success) return error("Invalid question filter.", 400, { code: "invalid_query" });
      if (!questionsLogged(context.env)) return json({ questionsLogged: false, items: [], nextBefore: null } satisfies DocsChatQuestionsResponse);

      const items = await new DocsChatLogRepository(context.env).listQuestions({
        projectId: access.projectId,
        ...(query.data.outcome ? { outcomes: [query.data.outcome] } : {}),
        ...(query.data.before ? { before: query.data.before } : {}),
        limit: QUESTIONS_PAGE_SIZE,
      });
      const response: DocsChatQuestionsResponse = {
        questionsLogged: true,
        items: items.map((item) => ({ ...item, createdAt: item.createdAt.toISOString() })),
        nextBefore: items.length === QUESTIONS_PAGE_SIZE ? items.at(-1)!.id : null,
      };
      return json(response);
    }),
  );

  app.get("/gaps", (context) =>
    withProjectAccess(context, "project.read", async (access) => {
      if (!questionsLogged(context.env)) return json({ questionsLogged: false, items: [] } satisfies DocsChatGapsResponse);
      const since = new Date(Date.now() - GAP_WINDOW_DAYS * DAY_MS);
      const gaps = await new DocsChatLogRepository(context.env).listGaps(access.projectId, since, GAPS_LIMIT);
      const response: DocsChatGapsResponse = {
        questionsLogged: true,
        items: gaps.map((gap) => ({ ...gap, lastAskedAt: gap.lastAskedAt.toISOString() })),
      };
      return json(response);
    }),
  );

  return app;
}

function questionsLogged(env: Pick<Env, "DOCS_CHAT_LOG_QUESTIONS">): boolean {
  return env.DOCS_CHAT_LOG_QUESTIONS === "true";
}

function sumUsage(days: readonly DocsChatUsageDay[]): DocsChatUsageTotals {
  return days.reduce<DocsChatUsageTotals>(
    (total, day) => ({
      questions: total.questions + day.questions,
      answered: total.answered + day.answered,
      noAnswer: total.noAnswer + day.noAnswer,
      fallback: total.fallback + day.fallback,
      failed: total.failed + day.failed,
      creditsUsed: total.creditsUsed + day.creditsUsed,
    }),
    { questions: 0, answered: 0, noAnswer: 0, fallback: 0, failed: 0, creditsUsed: 0 },
  );
}
