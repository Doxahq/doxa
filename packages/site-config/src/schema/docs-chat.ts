import { DOCS_CHAT_RULE_ACTIONS, DOCS_CHAT_SETTINGS_LIMITS as LIMITS } from "@doxahq/contracts/docs-chat";
import { z } from "zod";

/**
 * The owner's settings of the docs chat, under `features.ai`. Every field is
 * optional with no default, so a site without them keeps its stored shape.
 *
 * Two kinds of fields:
 * - `assistant` is public. The browser shows it (name, welcome, starters,
 *   support link), so it is part of public route data.
 * - `instructions` and `rules` are owner-only. Only the API reads them, from
 *   the published site settings. They never reach the browser.
 */

function boundedText(max: number) {
  return z.string().trim().min(1).max(max, `Use at most ${max} characters.`);
}

/**
 * An https URL without credentials, or a path on the docs host. A browser
 * reads `/\host` and `//host` as another host, so a path has no backslash, no
 * second leading slash, and no control or space character.
 */
function isSupportUrl(value: string): boolean {
  if (/[\\\s\u0000-\u001f\u007f]/.test(value)) return false;
  if (/^\/(?!\/)/.test(value)) return true;
  const url = URL.parse(value);
  return url !== null && url.protocol === "https:" && !url.username && !url.password;
}

export const docsChatSupportSchema = z
  .object({
    url: z.string().trim().max(2048).refine(isSupportUrl, "Use an https URL or a path that starts with /.").optional(),
    email: z.email().max(254).optional(),
    label: boundedText(LIMITS.supportLabelChars).optional(),
  })
  .strict()
  .refine((support) => support.url !== undefined || support.email !== undefined, {
    message: "Add a support URL or an email address.",
  });

export const docsChatAssistantSchema = z
  .object({
    name: boundedText(LIMITS.assistantNameChars).optional(),
    welcomeMessage: boundedText(LIMITS.welcomeMessageChars).optional(),
    starterQuestions: z
      .array(boundedText(LIMITS.starterQuestionChars))
      .max(LIMITS.starterQuestions, `Add at most ${LIMITS.starterQuestions} starter questions.`)
      .optional(),
    support: docsChatSupportSchema.optional(),
  })
  .strict();

export const docsChatRuleSchema = z
  .object({
    triggers: z
      .array(boundedText(LIMITS.ruleTriggerChars))
      .min(1, "Add at least one trigger phrase.")
      .max(LIMITS.ruleTriggers, `Add at most ${LIMITS.ruleTriggers} trigger phrases.`),
    action: z.enum(DOCS_CHAT_RULE_ACTIONS),
    text: boundedText(LIMITS.ruleTextChars),
  })
  .strict();

export const docsChatInstructionsSchema = boundedText(LIMITS.instructionsChars);

export const docsChatRulesSchema = z
  .array(docsChatRuleSchema)
  .max(LIMITS.rules, `Add at most ${LIMITS.rules} rules.`);

export type DocsChatAssistantSettings = z.infer<typeof docsChatAssistantSchema>;
export type DocsChatSupport = z.infer<typeof docsChatSupportSchema>;
export type DocsChatRule = z.infer<typeof docsChatRuleSchema>;
