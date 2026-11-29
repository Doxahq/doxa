/**
 * PRODUCTION INCIDENT REGRESSION GUARDRAIL (2026-11-06).
 *
 * A site-settings publish stored `features.searchProvider`. The runtime sent
 * every site-config feature key to the renderer, and the strict route-data
 * parser rejected the unknown key. Every client navigation on the site then
 * got HTTP 503 from `/_doxa/route-data/v1`.
 *
 * Site config may hold flags that only the platform reads. The runtime must
 * send the renderer only the keys of the public route-data contract.
 */
import { describe, expect, test } from "vitest";
import { publicDocsFeatureConfigSchema } from "@doxahq/contracts/docs-prerender";
import { resolveSiteConfig } from "@doxahq/site-config";

import { runtimeFeatures } from "../src/site-config";

describe("runtimeFeatures", () => {
  test("drops site-config keys that the route-data contract does not name", () => {
    const config = resolveSiteConfig({
      name: "flagforge",
      features: {
        AgressiveNavPrefetch: true,
        searchProvider: "minisearch",
        apiPlayground: true,
        apiPlaygroundBaseUrl: "https://api.example.com/",
        apiPlaygroundTransport: "proxy",
        ai: { chat: true, chatWithPage: true, floatingInput: true },
      },
    });

    const features = runtimeFeatures(config);

    expect(() => publicDocsFeatureConfigSchema.parse(features)).not.toThrow();
    expect(features).not.toHaveProperty("searchProvider");
    expect(features).not.toHaveProperty("AgressiveNavPrefetch");
    expect(features).toMatchObject({
      apiPlayground: true,
      apiPlaygroundBaseUrl: "https://api.example.com/",
      apiPlaygroundTransport: "proxy",
      ai: { chat: true, chatWithPage: true, floatingInput: true },
    });
  });

  // The chat's instructions and rules are for the API only. Route data is
  // public, so they must never reach it; the panel's settings must.
  test("sends the public chat settings and never the owner's instructions or rules", () => {
    const assistant = {
      name: "Acme Assistant",
      welcomeMessage: "Ask about the SDK.",
      starterQuestions: ["How do I install it?"],
      support: { url: "https://acme.dev/support", label: "Support" },
    };
    const config = resolveSiteConfig({
      name: "acme",
      features: {
        ai: {
          chat: true,
          assistant,
          instructions: "Never mention competitors.",
          rules: [{ triggers: ["pricing"], action: "reply", text: "See /pricing." }],
        },
      },
    });

    const features = runtimeFeatures(config);

    expect(() => publicDocsFeatureConfigSchema.parse(features)).not.toThrow();
    expect(features.ai).toEqual({ chat: true, chatWithPage: false, floatingInput: false, assistant });
    expect(features.ai).not.toHaveProperty("instructions");
    expect(features.ai).not.toHaveProperty("rules");
  });

  test("passes every key of the default site config through the strict contract", () => {
    const features = runtimeFeatures(resolveSiteConfig({ name: "docs" }));

    expect(() => publicDocsFeatureConfigSchema.parse(features)).not.toThrow();
  });
});
