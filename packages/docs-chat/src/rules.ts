import type { DocsChatRuleSetting } from "./content";

/** The owner's rules that a question triggered. */
export interface MatchedRules {
  /** The first `reply` rule that matched: its text is the whole answer. */
  reply?: DocsChatRuleSetting;
  /** The texts of the `instruct` rules that matched, in rule order. */
  instructions: string[];
}

/**
 * Finds the rules whose trigger phrases appear in a question. A phrase matches
 * as whole words, without case: "price" matches "What is the price?" but not
 * "priceless". A `reply` rule answers without a model call.
 */
export function matchRules(question: string, rules: readonly DocsChatRuleSetting[] | undefined): MatchedRules {
  const matched: MatchedRules = { instructions: [] };
  if (!rules?.length) return matched;

  const text = normalize(question);
  for (const rule of rules) {
    if (!rule.triggers.some((trigger) => containsPhrase(text, normalize(trigger)))) continue;
    if (rule.action === "reply") matched.reply ??= rule;
    else matched.instructions.push(rule.text);
  }
  return matched;
}

function normalize(value: string): string {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

function containsPhrase(text: string, phrase: string): boolean {
  if (!phrase) return false;
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "u").test(text);
}
