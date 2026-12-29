import {
  ACTIVE_GENERATION_MESSAGE,
  type GenerationJobDto,
  type GenerationStartResultDto,
} from "@doxahq/contracts";
import type { Env } from "../env";
import { billingConfigFor } from "../services/billing/config";
import type { BillingRefusal } from "../services/billing/generation-metering";
import type { GenerationStartOutcome } from "../services/generation-start";
import { repositoryRequiredMessage } from "../services/repository-required-message";
import { billingErrorResponse } from "./billing-errors";
import { error, json, notFound } from "./response";

/** The answer to a start of a production generation: by the generate route, and by the first run of an adoption. */
export function generationStartOutcomeResponse(
  outcome: GenerationStartOutcome,
  env?: Env,
): Response {
  switch (outcome.outcome) {
    case "not_found":
      return notFound();
    case "import_not_adopted":
      return error(outcome.message, 409, { code: "import_not_adopted" });
    case "repository_required":
      return error(repositoryRequiredMessage(outcome.reason), 409, {
        code: "repository_required",
        ...(outcome.reason ? { reason: outcome.reason } : {}),
      });
    case "paused":
      return error("Generation is currently paused by an administrator.", 409);
    case "active_conflict":
      return error(ACTIVE_GENERATION_MESSAGE, 409);
    case "already_active":
    case "started":
      return generationStartResponse(outcome.job, outcome.outcome);
    case "confirmation_required": {
      const result: GenerationStartResultDto = { job: null, ...outcome };
      return json(result);
    }
    case "dispatch_failed":
      return error(outcome.message, 500);
    case "billing_refused":
      return billingRefusalResponse(outcome.error, env);
    case "repository_too_large":
      return error(outcome.message, 422, {
        code: "repository_too_large",
        sizeKb: outcome.sizeKb,
        limitKb: outcome.limitKb,
      });
  }
}

/** Billing spec 10.6: 402 `credits_exhausted`, 403 `plan_limit` or another refusal, with a billing link. */
export function billingRefusalResponse(cause: BillingRefusal, env: Env | undefined): Response {
  const response = billingErrorResponse(cause, { returnBaseUrl: billingConfigFor(env).returnBaseUrl });
  return response ?? error("Billing refused the run.", 402);
}

function generationStartResponse(
  job: GenerationJobDto,
  outcome: "started" | "already_active",
): Response {
  const result: GenerationStartResultDto =
    outcome === "already_active"
      ? { job, outcome, message: ACTIVE_GENERATION_MESSAGE }
      : { job, outcome, message: null };
  return json(result, { status: 202 });
}
