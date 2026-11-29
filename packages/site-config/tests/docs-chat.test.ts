import { DOCS_CHAT_SETTINGS_LIMITS } from "@doxahq/contracts/docs-chat";
import { describe, expect, expectTypeOf, it } from "vitest";
import { parseSiteConfigStrict, resolveSiteConfig, toClientSiteConfig, type ClientSiteConfig } from "../src";
import { clientSiteConfigSchema } from "../src/client";

const fullChatSettings = {
  chat: true,
  chatWithPage: true,
  floatingInput: false,
  assistant: {
    name: "Acme Assistant",
    welcomeMessage: "Ask anything about the Acme SDK.",
    starterQuestions: ["How do I install the SDK?", "How do retries work?"],
    support: { url: "https://acme.dev/support", email: "help@acme.dev", label: "Contact support" },
  },
  instructions: "Answer in a friendly tone. Prefer TypeScript examples.",
  rules: [{ triggers: ["pricing", "refund"], action: "reply" as const, text: "See [Pricing](/pricing)." }],
};

function parseAi(ai: unknown) {
  return parseSiteConfigStrict({ name: "acme", features: { ai } });
}

describe("docs chat settings", () => {
  it("accepts the full set of chat settings", () => {
    const result = parseAi(fullChatSettings);
    expect(result.ok).toBe(true);
    expect(resolveSiteConfig({ name: "acme", features: { ai: fullChatSettings } }).features.ai).toEqual(fullChatSettings);
  });

  it("keeps the stored shape of a site without chat settings", () => {
    const ai = resolveSiteConfig({ name: "acme", features: { ai: { chat: true } } }).features.ai;
    expect(ai).toEqual({ chat: true, chatWithPage: false, floatingInput: false });
    expect(ai).not.toHaveProperty("assistant");
    expect(ai).not.toHaveProperty("instructions");
    expect(ai).not.toHaveProperty("rules");
  });

  it("refuses more starter questions than the limit", () => {
    const starterQuestions = Array.from({ length: DOCS_CHAT_SETTINGS_LIMITS.starterQuestions + 1 }, (_, i) => `Question ${i}?`);
    expect(parseAi({ chat: true, assistant: { starterQuestions } }).ok).toBe(false);
  });

  it("refuses instructions above the character limit", () => {
    const instructions = "a".repeat(DOCS_CHAT_SETTINGS_LIMITS.instructionsChars + 1);
    expect(parseAi({ chat: true, instructions }).ok).toBe(false);
  });

  it("needs a support URL or an email address", () => {
    expect(parseAi({ chat: true, assistant: { support: { label: "Help" } } }).ok).toBe(false);
    expect(parseAi({ chat: true, assistant: { support: { url: "/support" } } }).ok).toBe(true);
  });

  it("refuses a support URL that is not https or a docs path", () => {
    for (const url of [
      "http://acme.dev/support",
      "javascript:alert(1)",
      "//evil.example/x",
      "/\\evil.example/x",
      "https://user:pass@acme.dev",
      "/support page",
      "https://acme.dev/a\u0000b",
    ]) {
      expect(parseAi({ chat: true, assistant: { support: { url } } }).ok, url).toBe(false);
    }
  });

  it("needs at least one trigger phrase for a rule", () => {
    expect(parseAi({ chat: true, rules: [{ triggers: [], action: "instruct", text: "Link /pricing." }] }).ok).toBe(false);
  });

  it("refuses an unknown rule action and unknown keys", () => {
    expect(parseAi({ chat: true, rules: [{ triggers: ["x"], action: "run_code", text: "x" }] }).ok).toBe(false);
    expect(parseAi({ chat: true, assistant: { model: "claude-opus-5-5" } }).ok).toBe(false);
  });
});

describe("client site config", () => {
  // SECURITY: the page HTML carries the client config, so owner-only chat settings stay out.
  it("drops the owner's chat instructions and rules, and keeps the public assistant settings", () => {
    const client = toClientSiteConfig(resolveSiteConfig({ name: "acme", features: { ai: fullChatSettings } }));
    expect(client.features.ai).not.toHaveProperty("instructions");
    expect(client.features.ai).not.toHaveProperty("rules");
    expect(client.features.ai.assistant).toEqual(fullChatSettings.assistant);
    expect(JSON.stringify(client)).not.toContain("Prefer TypeScript examples");
  });

  it("has a schema and a type without the owner's chat settings", () => {
    const client = toClientSiteConfig(resolveSiteConfig({ name: "acme", features: { ai: fullChatSettings } }));
    expect(clientSiteConfigSchema.safeParse(client).success).toBe(true);
    for (const field of ["instructions", "rules"] as const) {
      const leaked = { ...client, features: { ...client.features, ai: { ...client.features.ai, [field]: fullChatSettings[field] } } };
      expect(clientSiteConfigSchema.safeParse(leaked).success).toBe(false);
    }
    expectTypeOf<ClientSiteConfig["features"]["ai"]>().not.toHaveProperty("instructions");
    expectTypeOf<ClientSiteConfig["features"]["ai"]>().not.toHaveProperty("rules");
    expectTypeOf<ClientSiteConfig["features"]["ai"]>().toHaveProperty("assistant");
  });
});
