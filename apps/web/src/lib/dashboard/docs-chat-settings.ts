import { DOCS_CHAT_SETTINGS_LIMITS, type DocsChatRuleAction } from "@doxahq/contracts/docs-chat"
import type { EditableSiteConfig } from "@doxahq/site-config"

/**
 * Pure updates of the chat settings in site config (`features.ai`). An empty
 * value removes its key, so a site keeps the smallest stored shape and an
 * unset field never reaches the published config as an empty string.
 */

export type AiSettings = EditableSiteConfig["features"]["ai"]
export type AssistantSettings = NonNullable<AiSettings["assistant"]>
export type SupportSettings = NonNullable<AssistantSettings["support"]>
export type ChatRule = NonNullable<AiSettings["rules"]>[number]

type AssistantTextField = "name" | "welcomeMessage"
type SupportField = keyof SupportSettings

/** Sets or clears one text field of the assistant. */
export function withAssistantText(ai: AiSettings, field: AssistantTextField, value: string): AiSettings {
  const { [field]: _previous, ...rest } = ai.assistant ?? {}
  return withAssistant(ai, value.trim() ? { ...rest, [field]: value } : rest)
}

/** The starter questions, without empty ones. No starters removes the key. */
export function withStarterQuestions(ai: AiSettings, questions: readonly string[]): AiSettings {
  const { starterQuestions: _previous, ...rest } = ai.assistant ?? {}
  const kept = questions.slice(0, DOCS_CHAT_SETTINGS_LIMITS.starterQuestions)
  return withAssistant(ai, kept.length > 0 ? { ...rest, starterQuestions: [...kept] } : rest)
}

/** Sets or clears one support field. Support with no field left is removed. */
export function withSupportField(ai: AiSettings, field: SupportField, value: string): AiSettings {
  const { support, ...rest } = ai.assistant ?? {}
  const { [field]: _previous, ...otherFields } = support ?? {}
  const next: SupportSettings = value.trim() ? { ...otherFields, [field]: value } : otherFields
  return withAssistant(ai, Object.keys(next).length > 0 ? { ...rest, support: next } : rest)
}

export function withInstructions(ai: AiSettings, value: string): AiSettings {
  const { instructions: _previous, ...rest } = ai
  return value.trim() ? { ...rest, instructions: value } : rest
}

export function withRules(ai: AiSettings, rules: readonly ChatRule[]): AiSettings {
  const { rules: _previous, ...rest } = ai
  return rules.length > 0 ? { ...rest, rules: [...rules] } : rest
}

export function newChatRule(action: DocsChatRuleAction = "reply"): ChatRule {
  return { triggers: [], action, text: "" }
}

/** Trigger phrases from a comma-separated input, without empty or repeated ones. */
export function parseTriggers(input: string): string[] {
  const seen = new Set<string>()
  const triggers: string[] = []
  for (const part of input.split(",")) {
    const trigger = part.trim()
    const key = trigger.toLowerCase()
    if (!trigger || seen.has(key)) continue
    seen.add(key)
    triggers.push(trigger)
  }
  return triggers.slice(0, DOCS_CHAT_SETTINGS_LIMITS.ruleTriggers)
}

export function formatTriggers(triggers: readonly string[]): string {
  return triggers.join(", ")
}

function withAssistant(ai: AiSettings, assistant: AssistantSettings): AiSettings {
  const { assistant: _previous, ...rest } = ai
  return Object.keys(assistant).length > 0 ? { ...rest, assistant } : rest
}
